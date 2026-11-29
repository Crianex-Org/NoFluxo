import 'dart:async';
import 'dart:convert';
import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'data/auth.dart';
import 'data/apple_api.dart';
import 'data/api.dart';
import 'data/store.dart';
import 'data/controller.dart';
import 'ui/screens.dart';
import 'ui/register.dart';
import 'ui/account_deletion.dart';
import 'ui/community.dart';
import 'ui/theme.dart';
import 'ui/reader.dart';
import 'ui/rewards_ui.dart';
import 'ui/stats_ui.dart';
import 'ui/study_setup.dart';
import 'ui/common.dart';

class AppConfig {
  const AppConfig(this.supabaseUrl, this.anonKey, this.apiUrl);
  final Uri supabaseUrl, apiUrl;
  final String anonKey;
  factory AppConfig.from(Map<String, String> values) {
    // Two modes, never mixed: the local development stack (plain http on
    // loopback with its dedicated ports) or production over https only.
    bool clean(Uri uri) =>
        uri.userInfo.isEmpty &&
        !uri.hasQuery &&
        !uri.hasFragment &&
        (uri.path.isEmpty || uri.path == '/');
    bool local(String key, Uri uri) =>
        uri.scheme == 'http' &&
        {'localhost', '127.0.0.1', '10.0.2.2'}.contains(uri.host) &&
        clean(uri) &&
        // A second local learner API (58433) may run beside another checkout's.
        (key == 'SUPABASE_URL' ? {58421} : {58430, 58433}).contains(uri.port);
    bool hosted(Uri uri) =>
        uri.scheme == 'https' &&
        uri.host.contains('.') &&
        !{'localhost', '127.0.0.1', '10.0.2.2'}.contains(uri.host) &&
        clean(uri) &&
        (!uri.hasPort || uri.port == 443);
    Uri url(String key) {
      final uri = Uri.parse(values[key] ?? '');
      if (!local(key, uri) && !hosted(uri)) {
        throw FormatException('Local or https configuration required: $key');
      }
      return uri;
    }

    final supabase = url('SUPABASE_URL'), api = url('API_BASE_URL');
    if (local('SUPABASE_URL', supabase) != local('API_BASE_URL', api)) {
      throw const FormatException('Local and production URLs cannot be mixed.');
    }

    final key = values['SUPABASE_ANON_KEY'] ?? '';
    if (key.isEmpty) {
      throw const FormatException('Public Supabase key required.');
    }
    if (key.startsWith('sb_secret_') || key.startsWith('sk-')) {
      throw const FormatException('Privileged keys cannot enter the app.');
    }
    if (key.split('.').length == 3) {
      final claims =
          jsonDecode(
                utf8.decode(
                  base64Url.decode(base64Url.normalize(key.split('.')[1])),
                ),
              )
              as Map;
      if (claims['role'] != 'anon') {
        throw const FormatException('Only the public anon key is permitted.');
      }
    }
    return AppConfig(supabase, key, api);
  }
}

Future<StudyController> bootstrap({http.Client? client}) async {
  WidgetsFlutterBinding.ensureInitialized();
  await dotenv.load(fileName: '.env');
  final config = AppConfig.from(dotenv.env);
  await Supabase.initialize(
    url: config.supabaseUrl.toString(),
    publishableKey: config.anonKey,
    httpClient: client,
    authOptions: const FlutterAuthClientOptions(
      localStorage: SecureAuthStorage(),
      pkceAsyncStorage: SecurePkceStorage(),
    ),
  );
  final sharedClient = client ?? http.Client();
  final apple = AppleAccountApi(config.apiUrl, sharedClient);
  final restoredUser = Supabase.instance.client.auth.currentUser;
  final auth = SupabaseAuthGateway(
    Supabase.instance.client,
    completeApple: apple.complete,
    verifyApple: apple.verify,
    pendingDeletion: await SecureAuthStorage.pendingDeletion(),
    restoredMethod: restoredUser == null
        ? null
        : await SecureAuthStorage.authMethod(restoredUser.id),
    pendingProvider: await SecureAuthStorage.pendingProvider(),
    restoredProfileReady:
        restoredUser != null &&
        await SecureAuthStorage.socialReady(restoredUser.id),
  );
  auth.observeAppleRevocations();
  unawaited(auth.checkProviderCredential());
  final store = await StudyStore.open();
  return StudyController(
    auth,
    StudyApi(config.apiUrl, auth, client: sharedClient),
    store,
    platform: defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android',
  );
}

Future<void> main() async {
  try {
    final controller = await bootstrap();
    runApp(StudyApp(controller: controller));
    unawaited(controller.sync());
  } catch (_) {
    runApp(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        home: const Scaffold(
          body: SafeArea(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text(
                'Configure o ambiente local para abrir o Project Agave.',
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class StudyApp extends StatefulWidget {
  const StudyApp({super.key, required this.controller});
  final StudyController controller;
  @override
  State<StudyApp> createState() => _StudyAppState();
}

class _StudyAppState extends State<StudyApp> with WidgetsBindingObserver {
  late GoRouter router;
  int epoch = 0;
  bool needsSetup = false;
  final routingRefresh = ValueNotifier(0);
  bool backgrounded = false;
  @override
  void initState() {
    super.initState();
    epoch = widget.controller.epoch;
    needsSetup = widget.controller.needsStudySetup;
    router = buildRouter();
    widget.controller.addListener(changed);
    WidgetsBinding.instance.addObserver(this);
  }

  void changed() {
    final gateChanged = needsSetup != widget.controller.needsStudySetup;
    needsSetup = widget.controller.needsStudySetup;
    if (epoch != widget.controller.epoch) {
      epoch = widget.controller.epoch;
      final old = router;
      setState(() => router = buildRouter());
      WidgetsBinding.instance.addPostFrameCallback((_) {
        old.dispose();
      });
    } else if (gateChanged) {
      // Sync/XP/preferences notifications must not refresh the router while
      // an imperative detail route is being popped.
      routingRefresh.value++;
    }
  }

  GoRouter buildRouter() {
    final c = widget.controller;
    final root = GlobalKey<NavigatorState>();
    return GoRouter(
      navigatorKey: root,
      refreshListenable: routingRefresh,
      initialLocation: c.auth.deletionProtocol != null
          ? '/deletion-status'
          : c.owner == null
          ? '/login'
          : '/study',
      redirect: (context, state) {
        if (c.owner == null) {
          return {
                '/login',
                '/login/register',
                '/deletion-status',
              }.contains(state.matchedLocation)
              ? null
              : '/login';
        }
        final location = state.matchedLocation;
        // Auth/profile readiness remains owned by AuthGateway. Personalization
        // cannot bypass it, and finishing setup replaces this one-way entry.
        if (c.needsStudySetup &&
            location != '/study-setup' &&
            location != '/account/delete' &&
            location != '/deletion-status') {
          return '/study-setup';
        }
        if (!c.needsStudySetup && location == '/study-setup') return '/study';
        if (location.startsWith('/login')) return '/study';
        return null;
      },
      routes: [
        GoRoute(
          path: '/study-setup',
          builder: (context, state) => StudySetupScreen(c: c),
        ),
        GoRoute(
          path: '/study-preferences',
          builder: (context, state) => StudySetupScreen(c: c, editing: true),
        ),
        GoRoute(
          path: '/deletion-status',
          builder: (context, state) => DeletionStatusScreen(c: c),
        ),
        GoRoute(
          path: '/account/delete',
          builder: (context, state) => AppleAccountDeletionScreen(c: c),
        ),
        GoRoute(
          path: '/login',
          builder: (context, state) => LoginScreen(c: c),
          routes: [
            GoRoute(
              path: 'register',
              builder: (context, state) => RegisterScreen(auth: c.auth),
            ),
          ],
        ),
        StatefulShellRoute.indexedStack(
          builder: (context, state, shell) => StudyShell(shell: shell),
          branches: [
            StatefulShellBranch(
              routes: [
                GoRoute(
                  path: '/study',
                  builder: (context, state) => SubjectsScreen(c: c),
                ),
              ],
            ),
            StatefulShellBranch(
              routes: [
                GoRoute(
                  path: '/reviews',
                  builder: (context, state) => ReviewsScreen(c: c),
                ),
              ],
            ),
            StatefulShellBranch(
              routes: [
                GoRoute(
                  path: '/account',
                  builder: (context, state) => AccountScreen(c: c),
                ),
              ],
            ),
          ],
        ),
        GoRoute(
          path: '/subject/:subject',
          builder: (context, state) =>
              TreeScreen(c: c, subject: state.pathParameters['subject']!),
        ),
        GoRoute(
          path: '/subject/:subject/node/:node',
          builder: (context, state) => TreeScreen(
            c: c,
            subject: state.pathParameters['subject']!,
            node: state.pathParameters['node'],
          ),
        ),
        GoRoute(
          path: '/topic/:subject/:topic',
          builder: (context, state) => TopicScreen(
            c: c,
            subject: state.pathParameters['subject']!,
            topic: state.pathParameters['topic']!,
          ),
        ),
        GoRoute(
          path: '/theory/:subject/:topic/:item',
          builder: (context, state) => TheoryScreen(
            c: c,
            subject: state.pathParameters['subject']!,
            topic: state.pathParameters['topic']!,
            item: state.pathParameters['item']!,
          ),
        ),
        GoRoute(
          path: '/comments/:subject/:item',
          builder: (context, state) => CommentsScreen(
            c: c,
            subject: state.pathParameters['subject']!,
            item: state.pathParameters['item']!,
          ),
        ),
        GoRoute(
          path: '/blocked',
          builder: (context, state) => BlockedAuthorsScreen(c: c),
        ),
        GoRoute(
          path: '/exam/:id',
          pageBuilder: (context, state) => MaterialPage(
            key: state.pageKey,
            fullscreenDialog: true,
            child: ExamScreen(
              c: c,
              id: state.pathParameters['id']!,
              prepared: switch (state.extra) {
                (epoch: final int epoch, exam: final Json exam)
                    when epoch == c.epoch &&
                        exam['id'] == state.pathParameters['id'] =>
                  exam,
                _ => null,
              },
            ),
          ),
        ),
        GoRoute(
          path: '/streak',
          builder: (context, state) => StreakScreen(c: c),
        ),
        GoRoute(
          path: '/devices',
          builder: (context, state) => DevicesScreen(c: c),
        ),
        GoRoute(
          path: '/session/:id',
          pageBuilder: (context, state) => MaterialPage(
            key: state.pageKey,
            fullscreenDialog: true,
            child: SessionScreen(c: c, id: state.pathParameters['id']!),
          ),
        ),
        GoRoute(
          path: '/progress/:subject',
          builder: (context, state) => ProgressScreen(
            c: c,
            subject: state.pathParameters['subject']!,
            focusTopic: state.uri.queryParameters['topic'],
          ),
        ),
        GoRoute(
          path: '/history/:subject',
          builder: (context, state) =>
              HistoryScreen(c: c, subject: state.pathParameters['subject']!),
        ),
        GoRoute(
          path: '/stats/:subject',
          builder: (context, state) =>
              StatsScreen(c: c, subject: state.pathParameters['subject']!),
        ),
      ],
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      backgrounded = true;
    } else if (state == AppLifecycleState.resumed && backgrounded) {
      backgrounded = false;
      unawaited(widget.controller.resume());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.controller.removeListener(changed);
    router.dispose();
    routingRefresh.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp.router(
    title: 'Project Agave',
    builder: (context, child) => StudyRecovery(
      notifier: widget.controller.resumeSignal,
      child: StudyTelemetry(controller: widget.controller, child: child!),
    ),
    debugShowCheckedModeBanner: false,
    theme: studyTheme(Brightness.light),
    darkTheme: studyTheme(Brightness.dark),
    themeMode: ThemeMode.system,
    locale: const Locale('pt', 'BR'),
    supportedLocales: const [Locale('pt', 'BR')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    routerConfig: router,
  );
}

class StudyShell extends StatelessWidget {
  const StudyShell({super.key, required this.shell});
  final StatefulNavigationShell shell;
  @override
  Widget build(BuildContext context) {
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    return Scaffold(
      body: shell,
      bottomNavigationBar: ios
          // Match CupertinoTabScaffold: fixed tab labels, scalable page content.
          ? MediaQuery.withNoTextScaling(
              child: CupertinoTabBar(
                currentIndex: shell.currentIndex,
                onTap: (i) =>
                    shell.goBranch(i, initialLocation: i == shell.currentIndex),
                items: const [
                  BottomNavigationBarItem(
                    icon: Icon(CupertinoIcons.book),
                    activeIcon: Icon(CupertinoIcons.book_fill),
                    label: 'Estudar',
                  ),
                  BottomNavigationBarItem(
                    icon: Icon(CupertinoIcons.arrow_clockwise),
                    label: 'Revisões',
                  ),
                  BottomNavigationBarItem(
                    icon: Icon(CupertinoIcons.person),
                    activeIcon: Icon(CupertinoIcons.person_fill),
                    label: 'Conta',
                  ),
                ],
              ),
            )
          : NavigationBar(
              selectedIndex: shell.currentIndex,
              onDestinationSelected: (i) =>
                  shell.goBranch(i, initialLocation: i == shell.currentIndex),
              destinations: const [
                NavigationDestination(
                  icon: Icon(Icons.menu_book),
                  label: 'Estudar',
                ),
                NavigationDestination(
                  icon: Icon(Icons.replay),
                  label: 'Revisões',
                ),
                NavigationDestination(
                  icon: Icon(Icons.person_outline),
                  selectedIcon: Icon(Icons.person),
                  label: 'Conta',
                ),
              ],
            ),
    );
  }
}
