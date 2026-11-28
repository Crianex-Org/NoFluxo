import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

import 'app/router.dart';
import 'core/config/app_config.dart';
import 'core/dev/dev_log.dart';
import 'core/services/auth_service.dart';
import 'core/services/local_notifications.dart';
import 'core/services/push_service.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/theme_mode_provider.dart';
import 'features/home/data/home_controller.dart';
import 'features/home/data/home_notification_scheduler.dart';
import 'features/home/data/home_sources.dart';
import 'features/integracoes/data/academic_sync.dart';
import 'features/integracoes/data/portal_silent_push.dart';
import 'features/integracoes/portal_config.dart';

@pragma('vm:entry-point')
Future<void> portalWorkerMain() async {
  WidgetsFlutterBinding.ensureInitialized();
  await handlePortalWorker();
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  registerApplePortalHandler();

  // Console de erros do modo dev: captura debugPrint + FlutterError para o
  // painel dentro do app (não existe em release).
  if (kDebugMode) DevLog.instalar();

  await Supabase.initialize(
    url: AppConfig.supabaseUrl,
    // A chave anon legada (JWT) é aceita como publishable key.
    publishableKey: AppConfig.supabaseAnonKey,
    authOptions: const FlutterAuthClientOptions(
      authFlowType: AuthFlowType.pkce,
    ),
  );

  // O piloto registra o callback silencioso antes de montar a interface.
  unawaited(initializePortalPush());

  // Banco de timezones para agendar notificações locais em horário de
  // Brasília independentemente do fuso do aparelho.
  tz_data.initializeTimeZones();

  // Tema salvo é lido antes do runApp: o primeiro frame já sai no modo certo.
  final temaInicial = await carregarThemeModeSalvo();

  runApp(
    ProviderScope(
      overrides: [
        themeModeProvider.overrideWith(() => ThemeModeNotifier(temaInicial)),
      ],
      child: const NoFluxoApp(),
    ),
  );
}

class NoFluxoApp extends ConsumerStatefulWidget {
  const NoFluxoApp({super.key});

  @override
  ConsumerState<NoFluxoApp> createState() => _NoFluxoAppState();
}

class _NoFluxoAppState extends ConsumerState<NoFluxoApp> {
  late final AppLifecycleListener _lifecycle;
  String? _launchPayload;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: _refreshHome);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        unawaited(_readNotificationLaunch());
        unawaited(_loadDeviceZone());
        final scope = ref.read(homeScopeProvider);
        _recordPortalPushScope(scope);
        if (portalIntegrationsEnabled && scope != null) {
          unawaited(ref.read(academicSyncProvider(scope)).refresh());
        }
      }
    });
  }

  Future<void> _loadDeviceZone() async {
    try {
      final device = await FlutterTimezone.getLocalTimezone();
      if (mounted) {
        ref.read(homeDeviceZoneProvider.notifier).state = tz.getLocation(
          device.identifier,
        );
      }
    } catch (_) {
      // A bounded series of local one-shots covers unavailable timezone APIs.
    }
  }

  void _recordPortalPushScope(HomeScope? scope) {
    unawaited(
      setPortalPushScope(
        scope?.key,
        sync: scope == null
            ? null
            : () => ref.read(academicSyncProvider(scope)),
      ).catchError((Object _) {}),
    );
  }

  void _refreshHome() {
    if (!mounted) return;
    unawaited(_loadDeviceZone());
    ref.read(homeNotificationSchedulerProvider).invalidateReadback();
    ref.read(homeReminderClockProvider.notifier).state++;
    final scope = ref.read(homeScopeProvider);
    if (scope != null) {
      unawaited(ref.read(homeControllerProvider(scope)).refresh());
      unawaited(ref.read(homeSourcesProvider(scope)).refresh());
      if (portalIntegrationsEnabled) {
        unawaited(ref.read(academicSyncProvider(scope)).resume());
      }
    }
  }

  Future<void> _readNotificationLaunch() async {
    try {
      final service = ref.read(localNotificationsProvider);
      service.onOpen = _openNotification;
      await service.initialize();
      final launch = await service.plugin.getNotificationAppLaunchDetails();
      if (!mounted || launch?.didNotificationLaunchApp != true) return;
      _launchPayload = launch?.notificationResponse?.payload;
      _dispatchPendingNotification();
    } catch (_) {
      // Notification support is optional on some platforms.
    }
  }

  void _dispatchPendingNotification() {
    final payload = _launchPayload;
    if (!mounted || payload == null || ref.read(homeScopeProvider) == null) {
      return;
    }
    _launchPayload = null;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _openNotification(payload);
    });
  }

  void _openNotification(String payload) {
    final router = ref.read(routerProvider);
    final scope = ref.read(homeScopeProvider);
    if (scope == null) return;
    if (payload.startsWith('/turmas') &&
        scope.subject != null &&
        Uri.tryParse(payload)?.path == '/turmas') {
      router.go(payload);
      return;
    }
    try {
      final data = jsonDecode(payload);
      if (data is! Map) return;
      final route = data['route'];
      if (data['owner'] != scope.key || route is! String) return;
      if (route == '/notificacoes') {
        router.push(route);
      } else if (const [
        '/inicio',
        '/inicio/prazos',
        if (portalIntegrationsEnabled) ...[
          '/inicio/academico/calendar',
          '/inicio/academico/grade',
          '/inicio/academico/announcement',
          '/inicio/academico/deadline',
        ],
        '/fluxograma',
        '/grade',
      ].contains(route)) {
        router.go(route);
      }
    } on FormatException {
      return;
    }
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);
    ref.watch(homeReminderRuntimeProvider);
    ref.listen(homeScopeProvider, (_, scope) {
      _recordPortalPushScope(scope);
      _dispatchPendingNotification();
      if (portalIntegrationsEnabled && scope != null) {
        unawaited(ref.read(academicSyncProvider(scope)).refresh());
      }
    });

    // Registra o aparelho para push quando o aluno loga (no-op seguro
    // enquanto o Firebase não estiver configurado — ver docs/PUSH_SETUP.md).
    ref.listen(authProvider, (anterior, atual) {
      final logouAgora =
          atual.valueOrNull?.status == AuthStatus.loggedIn &&
          anterior?.valueOrNull?.status != AuthStatus.loggedIn;
      if (logouAgora) {
        ref
            .read(pushServiceProvider)
            .init(onNavigate: (rota) => router.go(rota));
      }
    });

    return MaterialApp.router(
      title: 'NoFluxo UnB',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: ref.watch(themeModeProvider),
      routerConfig: router,
    );
  }
}
