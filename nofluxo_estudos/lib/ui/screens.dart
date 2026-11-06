import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import '../data/api.dart';
import '../data/controller.dart';
import '../data/course_groups.dart';
import '../data/links.dart';
import 'common.dart';
import 'curriculum.dart';
import 'preparation_ui.dart';
import 'community.dart';
import 'course_catalog.dart';
import 'reader.dart';
import 'explanation_viewer.dart';
import 'marks.dart';
import 'path_ui.dart';
import 'rewards_ui.dart';
import '../data/rewards.dart';
import 'session_ui.dart';
import 'trail_ui.dart';
import 'social_sign_in.dart';
import 'theme.dart';
import 'topic_statistics.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final email = TextEditingController();
  final password = TextEditingController();
  final form = GlobalKey<FormState>();
  bool busy = false, showPassword = false;
  String? error;
  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (busy || !form.currentState!.validate()) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.c.auth.login(email.text, password.text);
    } catch (_) {
      if (mounted) {
        setState(
          () => error =
              'Não foi possível entrar. Confira seu email e senha e tente novamente.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final top = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        body: ListView(
          padding: EdgeInsets.zero,
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: [
            // The hero runs under the status bar, so its icons stay legible;
            // its rounded foot matches the app's cards. Its text scale is
            // capped so large text never pushes the form off screen.
            MediaQuery.withClampedTextScaling(
              maxScaleFactor: 1.3,
              child: DecoratedBox(
                decoration: ShapeDecoration(
                  gradient: p.hero,
                  shape: const RoundedSuperellipseBorder(
                    borderRadius: BorderRadius.vertical(
                      bottom: Radius.circular(32),
                    ),
                  ),
                ),
                child: Padding(
                  padding: EdgeInsets.fromLTRB(24, top + 40, 24, 36),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Align(
                        alignment: Alignment.centerLeft,
                        child: ProjectAgaveWordmark(
                          key: const Key('login-wordmark'),
                          color: p.onBrand,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Estudos',
                        style: t.headlineMedium?.copyWith(
                          color: p.onBrand,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        'Teoria, prática e revisão no seu ritmo.',
                        style: t.bodyLarge?.copyWith(color: p.onBrandMuted),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(
                24,
                28,
                24,
                24 + MediaQuery.paddingOf(context).bottom,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Entrar', style: t.titleLarge),
                  const SizedBox(height: 4),
                  Text(
                    'Entre com sua conta ou crie uma no primeiro acesso.',
                    style: t.bodyMedium?.copyWith(
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 20),
                  if (widget.c.auth.deletionProtocol != null)
                    TextButton(
                      onPressed: () => context.go('/deletion-status'),
                      child: const Text('Acompanhar exclusão solicitada'),
                    ),
                  SocialSignIn(auth: widget.c.auth, disabled: busy),
                  const SizedBox(height: 20),
                  AutofillGroup(
                    child: Form(
                      key: form,
                      child: Column(
                        spacing: 16,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          TextFormField(
                            key: const Key('login-email'),
                            controller: email,
                            decoration: const InputDecoration(
                              labelText: 'Email',
                            ),
                            keyboardType: TextInputType.emailAddress,
                            autofillHints: const [AutofillHints.email],
                            textInputAction: TextInputAction.next,
                            onFieldSubmitted: (_) =>
                                FocusScope.of(context).nextFocus(),
                            validator: (v) => v != null && v.contains('@')
                                ? null
                                : 'Informe seu email.',
                          ),
                          TextFormField(
                            key: const Key('login-password'),
                            controller: password,
                            decoration: InputDecoration(
                              labelText: 'Senha',
                              suffixIcon: IconButton(
                                key: const Key('login-show-password'),
                                tooltip: showPassword
                                    ? 'Ocultar senha'
                                    : 'Mostrar senha',
                                onPressed: () => setState(
                                  () => showPassword = !showPassword,
                                ),
                                icon: Icon(
                                  showPassword
                                      ? symbol(
                                          context,
                                          CupertinoIcons.eye_slash,
                                          Icons.visibility_off_outlined,
                                        )
                                      : symbol(
                                          context,
                                          CupertinoIcons.eye,
                                          Icons.visibility_outlined,
                                        ),
                                ),
                              ),
                            ),
                            obscureText: !showPassword,
                            autofillHints: const [AutofillHints.password],
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => submit(),
                            validator: (v) => v != null && v.isNotEmpty
                                ? null
                                : 'Informe sua senha.',
                          ),
                          if (error != null) Notice(error!, error: true),
                          ChunkyButton(
                            buttonKey: const Key('login-submit'),
                            onPressed: busy ? null : submit,
                            child: busy
                                ? const SizedBox(
                                    width: 24,
                                    height: 24,
                                    child: CircularProgressIndicator.adaptive(),
                                  )
                                : const Text('Entrar'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextButton(
                    key: const Key('login-register'),
                    onPressed: busy
                        ? null
                        : () => context.push('/login/register'),
                    child: const Text('Ainda não tem conta? Criar conta'),
                  ),
                  TextButton(
                    key: const Key('login-recovery'),
                    onPressed: busy
                        ? null
                        : () async {
                            if (!await openExternal(StudyLinks.recovery) &&
                                context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text(
                                    'Abra a página de recuperação de senha no navegador.',
                                  ),
                                ),
                              );
                            }
                          },
                    child: const Text('Esqueci minha senha'),
                  ),
                  const SizedBox(height: 24),
                  Center(
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: 'Project Agave',
                            style: TextStyle(
                              color: p.brandInk,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const TextSpan(text: '  ·  by Crianex'),
                        ],
                      ),
                      style: t.labelMedium?.copyWith(
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class SubjectsScreen extends StatefulWidget {
  const SubjectsScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<SubjectsScreen> createState() => _SubjectsScreenState();
}

class _SubjectsScreenState extends State<SubjectsScreen> {
  String query = '';
  late Future<Json> future;
  Activity? activity;
  @override
  void initState() {
    super.initState();
    load();
    unawaited(widget.c.entered('subjects'));
    seenRewards = widget.c.rewardsVersion;
    widget.c.addListener(rewardsChanged);
  }

  @override
  void dispose() {
    widget.c.removeListener(rewardsChanged);
    super.dispose();
  }

  void load({bool refresh = false}) {
    future = widget.c.get('subjects', refresh: refresh);
    unawaited(loadActivity());
  }

  /// Rewards never block the catalogue: any failure hides that layer.
  Future<void> loadActivity() async {
    final owner = widget.c.owner;
    Activity? value;
    try {
      value = await widget.c.activity();
    } catch (_) {
      value = null;
    }
    if (mounted && widget.c.owner == owner) setState(() => activity = value);
  }

  bool visible = true;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    visible = TickerMode.valuesOf(context).enabled;
    rewardsChanged();
  }

  int seenRewards = 0;
  void rewardsChanged() {
    if (visible && widget.c.rewardsVersion != seenRewards) {
      seenRewards = widget.c.rewardsVersion;
      unawaited(loadActivity());
    }
  }

  Future<void> open(Json subject) async {
    unawaited(
      widget.c.updatePrefs((p) => p.copyWith(lastSubject: subject['id'])),
    );
    await context.push<void>('/subject/${subject['id']}');
    if (mounted) unawaited(loadActivity());
  }

  @override
  Widget build(BuildContext context) => LoadView(
    title: 'Estudar',
    cached: () => widget.c.cachedContent('subjects'),
    revalidate: () => setState(load),
    compact: false,
    future: future,
    retry: () => setState(() => load(refresh: true)),
    builder: (data) => ListenableBuilder(
      listenable: widget.c,
      builder: (context, _) {
        final subjects = [...(data['subjects'] as List).cast<Json>()];
        final selected =
            widget.c.auth.studySetup?.subjectIds ?? const <String>{};
        // Keep the entire published catalog discoverable, with chosen subjects
        // first. This preference never grants or removes content access.
        subjects.sort((a, b) {
          final priority = (selected.contains(a['id']) ? 0 : 1).compareTo(
            selected.contains(b['id']) ? 0 : 1,
          );
          return priority != 0
              ? priority
              : (a['title'] as String).compareTo(b['title'] as String);
        });
        final prefs = widget.c.prefs;
        final gamified = prefs.gamification ? activity : null;
        final group = prefs.courseGroup;
        final matching = group.courses(subjects);
        void selectGroup(value) => unawaited(
          widget.c.updatePrefs((p) => p.copyWith(courseGroup: value)),
        );
        final next =
            matching.where((s) => s['id'] == prefs.lastSubject).firstOrNull ??
            matching.firstOrNull;
        return StudyPage(
          title: 'Estudar',
          actions: [
            IconButton(
              tooltip: 'Atualizar',
              onPressed: () => setState(() => load(refresh: true)),
              icon: Icon(
                symbol(context, CupertinoIcons.refresh, Icons.refresh),
              ),
            ),
          ],
          children: [
            if (widget.c.cachedOffline)
              const Notice('Conteúdo salvo neste aparelho.'),
            if (gamified != null) ...[
              StatPills(activity: gamified, goal: prefs.goal),
              const SizedBox(height: 16),
            ],
            if (next != null)
              ContinueHero(
                subjectTitle: next['title'],
                activity: gamified,
                goal: prefs.goal,
                onContinue: () => open(next),
              ),
            if (gamified != null) ...[
              WeekStrip(activity: gamified),
              const SizedBox(height: 8),
            ],
            const SectionLabel('Seus percursos'),
            if (subjects.length > 6)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: TextField(
                  key: const Key('subject-search'),
                  decoration: const InputDecoration(
                    labelText: 'Buscar percurso',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (value) => setState(() => query = value),
                ),
              ),
            CourseGroupPicker(
              courses: subjects,
              selected: group,
              onSelected: selectGroup,
            ),
            ...courseCatalogEntries(
              context: context,
              courses: query.trim().isEmpty
                  ? subjects
                  : subjects
                        .where(
                          (subject) => subject['title']
                              .toString()
                              .toLowerCase()
                              .contains(query.trim().toLowerCase()),
                        )
                        .toList(),
              selected: group,
              onOpen: open,
              onShowAll: () => selectGroup(CourseGroup.all),
            ),
          ],
        );
      },
    ),
  );
}

class HomeStudyEntry extends StatefulWidget {
  const HomeStudyEntry({super.key, required this.c, required this.subject});
  final StudyController c;
  final Json subject;
  @override
  State<HomeStudyEntry> createState() => _HomeStudyEntryState();
}

class _HomeStudyEntryState extends State<HomeStudyEntry> {
  late Future<Json> future;
  String? owner;
  int epoch = -1;
  @override
  void initState() {
    super.initState();
    load();
  }

  void load() {
    owner = widget.c.owner;
    epoch = widget.c.epoch;
    future = widget.c.get('subjects/${widget.subject['id']}/tree');
  }

  @override
  void didUpdateWidget(HomeStudyEntry oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.c != widget.c ||
        oldWidget.subject != widget.subject ||
        owner != widget.c.owner ||
        epoch != widget.c.epoch) {
      load();
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Json>(
    future: future,
    builder: (context, snapshot) {
      // A neutral canonical starting point, never a personal recommendation or resume claim.
      if (widget.c.owner != owner || widget.c.epoch != epoch) {
        return const SizedBox.shrink();
      }
      final matching =
          snapshot.connectionState == ConnectionState.done &&
          snapshot.data?['subject']?['id'] == widget.subject['id'];
      final nodes = matching
          ? (snapshot.data?['nodes'] as List?)?.cast<Json>() ?? <Json>[]
          : <Json>[];
      final preparation = matching
          ? OptionalPreparation.fromTree(snapshot.data!)
          : null;
      final first = firstStudyTopic(
        preparation != null &&
                widget.c.prefs.skippedPreparation.contains(widget.subject['id'])
            ? preparation.withoutPreparation(nodes)
            : nodes,
      );
      return CourseCard(
        key: Key('subject-${widget.subject['id']}'),
        title: widget.subject['title'],
        kind: widget.subject['kind'],
        loading: snapshot.connectionState != ConnectionState.done,
        studyTitle:
            preparation != null &&
                !widget.c.prefs.skippedPreparation.contains(
                  widget.subject['id'],
                )
            ? 'Pré-cálculo (opcional)'
            : first?['title'],
        onStudy: first == null
            ? null
            : () => context.push<void>(
                preparation != null &&
                        !widget.c.prefs.skippedPreparation.contains(
                          widget.subject['id'],
                        )
                    ? '/subject/${widget.subject['id']}'
                    : '/topic/${widget.subject['id']}/${first['topic_revision_id']}',
              ),
        onTap: () => context.push<void>('/subject/${widget.subject['id']}'),
      );
    },
  );
}

class TreeScreen extends StatefulWidget {
  const TreeScreen({
    super.key,
    required this.c,
    required this.subject,
    this.node,
  });
  final StudyController c;
  final String subject;
  final String? node;
  @override
  State<TreeScreen> createState() => _TreeScreenState();
}

class _TreeScreenState extends State<TreeScreen> {
  late Future<Json> future;
  Map<String, Json> progress = {};

  /// The suggestion needs real progress; while unknown, no node is "atual".
  bool progressLoaded = false;
  late int loadedEpoch;
  bool preparing = false;
  bool scrolled = false;
  String? error;
  final currentKey = GlobalKey();
  @override
  void initState() {
    super.initState();
    loadedEpoch = widget.c.epoch;
    widget.c.addListener(controllerChanged);
    load();
    unawaited(widget.c.entered('tree'));
  }

  void controllerChanged() {
    if (!mounted) return;
    setState(() {
      if (loadedEpoch != widget.c.epoch) {
        loadedEpoch = widget.c.epoch;
        progress = {};
        progressLoaded = false;
        scrolled = false;
        error = null;
        preparing = false;
        load();
      }
    });
  }

  @override
  void dispose() {
    widget.c.removeListener(controllerChanged);
    super.dispose();
  }

  void load({bool refresh = false}) {
    future = widget.c.get('subjects/${widget.subject}/tree', refresh: refresh);
    unawaited(loadProgress());
  }

  /// Node states are decoration: a failed projection leaves nodes neutral.
  Future<void> loadProgress() async {
    final owner = widget.c.owner;
    final epoch = widget.c.epoch;
    try {
      final value = await widget.c.get('subjects/${widget.subject}/progress');
      if (!mounted || widget.c.owner != owner || widget.c.epoch != epoch) {
        return;
      }
      setState(() {
        progress = {
          for (final t in (value['topics'] as List).cast<Json>())
            t['topic_revision_id'] as String: t,
        };
        progressLoaded = true;
      });
    } catch (_) {
      /* Neutral nodes. */
    }
  }

  Future<void> startGeneral() async {
    if (preparing) return;
    setState(() => preparing = true);
    try {
      final s = await widget.c.prepare(widget.subject, null, 'general');
      if (mounted) await context.push('/session/${s['id']}');
      if (mounted) unawaited(loadProgress());
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => preparing = false);
    }
  }

  Future<void> startExam() async {
    if (preparing) return;
    setState(() => preparing = true);
    try {
      final epoch = widget.c.epoch;
      final exam = await widget.c.prepareExam(widget.subject);
      if (mounted && epoch == widget.c.epoch) {
        await context.push(
          '/exam/${exam['id']}',
          extra: (epoch: epoch, exam: exam),
        );
      }
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => preparing = false);
    }
  }

  Future<void> diagnose(Json node) async {
    if (preparing) return;
    setState(() {
      preparing = true;
      error = null;
    });
    try {
      final session = await widget.c.prepare(
        widget.subject,
        node['topic_revision_id'],
        'diagnostic',
      );
      if (mounted) await context.push('/session/${session['id']}');
      if (mounted) unawaited(loadProgress());
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => preparing = false);
    }
  }

  void setPreparationSkipped(bool skipped) {
    unawaited(
      widget.c.updatePrefs((p) {
        final values = {...p.skippedPreparation};
        skipped ? values.add(widget.subject) : values.remove(widget.subject);
        return p.copyWith(skippedPreparation: values);
      }),
    );
    setState(() {});
  }

  Future<void> skipPreparation(
    OptionalPreparation preparation,
    List<Json> nodes,
  ) async {
    if (preparing) return;
    setState(() => preparing = true);
    setPreparationSkipped(true);
    try {
      final first = firstStudyTopic(preparation.withoutPreparation(nodes));
      if (first != null) await study(first);
    } finally {
      if (mounted) setState(() => preparing = false);
    }
  }

  Future<void> study(Json node) async {
    await context.push('/topic/${widget.subject}/${node['topic_revision_id']}');
    if (mounted) unawaited(loadProgress());
  }

  String counts(Json node) {
    final q = node['questions'] ?? 0, t = node['theories'] ?? 0;
    return '$q ${q == 1 ? 'questão' : 'questões'} · $t ${t == 1 ? 'teoria' : 'teorias'}';
  }

  String bandTitle(Json node, Json data, int siblings) {
    String norm(Object? v) => v
        .toString()
        .replaceAll(RegExp(r'[·—–-]'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim()
        .toLowerCase();
    return widget.node == null &&
            siblings == 1 &&
            node['topic_revision_id'] == null &&
            norm(node['title']) == norm(data['subject']['title'])
        ? 'Ver programa'
        : node['title'];
  }

  /// Experimental trail row: zigzag node + fluxograma arrows (see trail_ui).
  Widget trailRow(
    PathEntry entry,
    List<PathEntry> entries,
    List<Json> nodes,
    String? suggested,
    double scale,
    double width,
    PathStyle style,
  ) {
    // The trail runs through inline unit headers and topics; branch cards break it.
    final i = entries.indexOf(entry);
    bool inTrail(PathEntry e) =>
        e is TopicEntry || (e is UnitEntry && e.inline);
    final topics = <PathEntry>[];
    for (final e in entries) {
      if (e is TopicEntry) topics.add(e);
    }
    double alignOf(PathEntry e) => trailAlign(topics.indexOf(e), width, scale);
    PathEntry? prevTopic, nextTopic;
    for (var k = i - 1; k >= 0 && inTrail(entries[k]); k--) {
      if (entries[k] is TopicEntry) {
        prevTopic = entries[k];
        break;
      }
    }
    for (var k = i + 1; k < entries.length && inTrail(entries[k]); k++) {
      if (entries[k] is TopicEntry) {
        nextTopic = entries[k];
        break;
      }
    }
    if (entry is UnitEntry) {
      return TrailRow(
        key: Key('node-${entry.node['id']}'),
        style: style,
        header: true,
        incoming: prevTopic != null,
        align: nextTopic == null ? 0 : alignOf(nextTopic),
        nextAlign: nextTopic == null ? null : alignOf(nextTopic),
        child: TrailUnitHeader(
          title: entry.node['title'],
          learned: leafProgress(nodes, entry.node['id'], progress).$1,
          total: leafProgress(nodes, entry.node['id'], progress).$2,
        ),
      );
    }
    final node = entry.node;
    final topic = progress[node['topic_revision_id']];
    final state = nodeState(topic);
    final attempts = ((topic?['valid_attempts'] as num?) ?? 0).toInt();
    final isCurrent = node['id'] == suggested;
    return TrailRow(
      style: style,
      align: alignOf(entry),
      incoming: prevTopic != null,
      nextAlign: nextTopic == null ? null : alignOf(nextTopic),
      child: Builder(
        builder: (nodeContext) {
          void open() {
            final box = nodeContext.findRenderObject() as RenderBox;
            unawaited(
              showNodeCard(
                context,
                anchor: box.localToGlobal(Offset.zero) & box.size,
                title: node['title'],
                state: state,
                meta: counts(node),
                recent: attempts == 0 ? null : recentLabel(topic),
                current: isCurrent,
                onStudy: () => study(node),
              ),
            );
          }

          final key = isCurrent ? currentKey : Key('node-${node['id']}');
          return KeyedSubtree(
            key: isCurrent ? Key('node-${node['id']}') : null,
            child: style == PathStyle.cartoes
                ? StudyMateriaCard(
                    key: key,
                    title: node['title'],
                    state: state,
                    current: isCurrent,
                    questions: (node['questions'] as num?)?.toInt(),
                    recent: attempts == 0 ? null : recentLabel(topic),
                    onTap: open,
                  )
                : TrailCircleNode(
                    key: key,
                    title: node['title'],
                    state: state,
                    current: isCurrent,
                    onTap: open,
                  ),
          );
        },
      ),
    );
  }

  void scrollToCurrent() {
    if (scrolled) return;
    scrolled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = currentKey.currentContext;
      if (ctx == null || !ctx.mounted) return;
      unawaited(
        Scrollable.ensureVisible(
          ctx,
          alignment: .4,
          duration: StudyMotion.state(ctx),
          curve: Curves.easeOutQuint,
        ),
      );
    });
  }

  @override
  Widget build(BuildContext context) => LoadView(
    key: ValueKey(loadedEpoch),
    title: 'Percurso',
    compact: true,
    future: future,
    cached: () => widget.c.cachedContent('subjects/${widget.subject}/tree'),
    revalidate: () => setState(load),
    retry: () => setState(() => load(refresh: true)),
    builder: (data) {
      final nodes = (data['nodes'] as List).cast<Json>();
      final current = widget.node == null
          ? null
          : nodes.where((n) => n['id'] == widget.node).firstOrNull;
      final preparation = OptionalPreparation.fromTree(data);
      final skippedPreparation = widget.c.prefs.skippedPreparation.contains(
        widget.subject,
      );
      final effectiveParent = preparation == null
          ? widget.node
          : widget.node ??
                wrapperRoot(nodes, data['subject']['title'])?['id'] as String?;
      final showPreparation =
          preparation != null &&
          (effectiveParent == preparation.unit['parent_id'] ||
              widget.node == preparation.unit['id']);
      final pathNodes =
          preparation != null &&
              skippedPreparation &&
              widget.node != preparation.unit['id']
          ? preparation.withoutPreparation(nodes)
          : nodes;
      final historical = occurrenceGroup(data);
      final hasOccurrence = historical?['status'] == 'available';
      final byOccurrence =
          hasOccurrence &&
          widget.c.prefs.unitOrder[widget.subject] == 'occurrence';
      int occurrenceCompare(Json a, Json b) {
        final ac =
            nodeOccurrence(historical, a['id'])?['question_count'] as num? ?? 0;
        final bc =
            nodeOccurrence(historical, b['id'])?['question_count'] as num? ?? 0;
        final count = bc.compareTo(ac);
        if (count != 0) return count;
        final order = (a['position'] as num).compareTo(b['position'] as num);
        return order != 0 ? order : '${a['id']}'.compareTo('${b['id']}');
      }

      final entries = pathEntries(
        pathNodes,
        effectiveParent,
        compare: byOccurrence ? occurrenceCompare : null,
      );
      final suggested = progressLoaded
          ? suggestedTopic(
              nodes,
              entries,
              progress,
              ((data['prerequisites'] as List?) ?? const []).cast<Json>(),
            )
          : null;
      if (suggested != null &&
          entries.length > 3 &&
          !showPreparation &&
          !byOccurrence &&
          !hasOccurrence) {
        scrollToCurrent();
      }
      final siblings = childrenOf(nodes, widget.node).length;
      // The fluxo: inline unit headers and topic cards on one spine.
      final flow = [
        for (final e in entries)
          if (e is TopicEntry || (e is UnitEntry && e.inline)) e,
      ];
      final activeUntil = flow.indexWhere((e) => e.node['id'] == suggested);
      // Release always shows matéria cards: earlier builds persisted 'fluxo' as
      // the default, so the stored value only counts with the debug selector.
      final style = kDebugMode
          ? pathStyleFrom(widget.c.prefs.pathStyle)
          : PathStyle.cartoes;
      final width =
          MediaQuery.sizeOf(context).width -
          2 * (MediaQuery.sizeOf(context).width < 360 ? 16 : 24);
      final scale = MediaQuery.textScalerOf(context).scale(1);
      return StudyPage(
        title: 'Percurso',
        compact: true,
        children: [
          StudyIntro(title: current?['title'] ?? data['subject']['title']),
          if (CourseGroup.forKind(data['subject']['kind']) ==
              CourseGroup.concursos) ...[
            const SizedBox(height: 12),
            if (hasOccurrence) ...[
              DropdownButtonFormField<String>(
                key: ValueKey('unit-order-$byOccurrence'),
                initialValue: byOccurrence ? 'occurrence' : 'program',
                decoration: const InputDecoration(
                  labelText: 'Ordenar unidades e tópicos',
                ),
                items: const [
                  DropdownMenuItem(
                    value: 'program',
                    child: Text('Ordem do programa'),
                  ),
                  DropdownMenuItem(
                    value: 'occurrence',
                    child: Text('Mais frequentes nas provas'),
                  ),
                ],
                onChanged: (value) {
                  scrolled = true;
                  unawaited(
                    widget.c.updatePrefs(
                      (p) => p.copyWith(
                        unitOrder: {
                          ...p.unitOrder,
                          widget.subject: value ?? 'program',
                        },
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 8),
              Text(
                '${historical!['mapped_question_count']} questões mapeadas · ${historical['total_exam_count']} provas'
                '${data['past_exams']['default_relation'] == 'related_concurso' ? ' relacionadas' : ''}'
                '${historical['partial'] == true ? ' · base parcial' : ''}',
              ),
            ] else
              const Text('Ocorrência nas provas: base ainda não disponível.'),
          ],
          if (entries.isNotEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text(
                'Segure uma unidade ou tópico para ver estatísticas.',
              ),
            ),
          if (data['content_notice'] is String)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Notice(data['content_notice'] as String),
            ),
          if (showPreparation)
            PreparationCard(
              preparation: preparation,
              progress: progress,
              skipped: skippedPreparation,
              busy: preparing,
              onReview: () {
                setPreparationSkipped(false);
                if (widget.node != preparation.unit['id']) {
                  context.push(
                    '/subject/${widget.subject}/node/${preparation.unit['id']}',
                  );
                }
              },
              onSkip: () => unawaited(skipPreparation(preparation, nodes)),
              onRestore: () => setPreparationSkipped(false),
              onDiagnose: (node) => unawaited(diagnose(node)),
            ),
          if (current?['topic_revision_id'] != null)
            StudyTile(
              title: 'Estudar este conteúdo',
              subtitle: counts(current!),
              onTap: () => study(current),
            ),
          if (error != null) Notice(error!, error: true),
          if (entries.isNotEmpty) const SizedBox(height: 8),
          if (flow.isNotEmpty) const StatusLegend(),
          if (style != PathStyle.fluxo && flow.isNotEmpty)
            TrailLegend(byOccurrence: byOccurrence),
          for (final entry in entries)
            Semantics(
              onLongPress: () => unawaited(
                showTopicStatistics(
                  context,
                  widget.c,
                  subject: widget.subject,
                  title: entry.node['title'],
                  node: entry.node['id'],
                ),
              ),
              child: GestureDetector(
                onLongPress: () => unawaited(
                  showTopicStatistics(
                    context,
                    widget.c,
                    subject: widget.subject,
                    title: entry.node['title'],
                    node: entry.node['id'],
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (entry is UnitEntry && !entry.inline)
                      BranchCard(
                        key: Key('node-${entry.node['id']}'),
                        title: bandTitle(entry.node, data, siblings),
                        highlight: siblings == 1,
                        overline:
                            '${entry.count} ${entry.count == 1 ? 'parte' : 'partes'}',
                        learned: progress.isEmpty
                            ? null
                            : leafProgress(
                                nodes,
                                entry.node['id'],
                                progress,
                              ).$1,
                        total: progress.isEmpty
                            ? null
                            : leafProgress(
                                nodes,
                                entry.node['id'],
                                progress,
                              ).$2,
                        onTap: () => context.push(
                          '/subject/${widget.subject}/node/${entry.node['id']}',
                        ),
                      )
                    else if (style != PathStyle.fluxo)
                      trailRow(
                        entry,
                        entries,
                        nodes,
                        suggested,
                        scale,
                        width,
                        style,
                      )
                    else
                      FlowRow(
                        key: Key('node-${entry.node['id']}'),
                        first: identical(entry, flow.first),
                        last: identical(entry, flow.last),
                        node: entry is UnitEntry,
                        active: flow.indexOf(entry) <= activeUntil,
                        child: switch (entry) {
                          UnitEntry(:final node) => UnitHeader(
                            title: node['title'],
                            learned: leafProgress(
                              nodes,
                              node['id'],
                              progress,
                            ).$1,
                            total: leafProgress(nodes, node['id'], progress).$2,
                          ),
                          TopicEntry(:final node) => Builder(
                            builder: (cardContext) {
                              final topic = progress[node['topic_revision_id']];
                              final state = nodeState(topic);
                              final attempts =
                                  ((topic?['valid_attempts'] as num?) ?? 0)
                                      .toInt();
                              final isCurrent = node['id'] == suggested;
                              return StudyMateriaCard(
                                key: isCurrent ? currentKey : null,
                                title: node['title'],
                                state: state,
                                current: isCurrent,
                                questions: (node['questions'] as num?)?.toInt(),
                                recent: attempts == 0
                                    ? null
                                    : recentLabel(topic),
                                onTap: () {
                                  final box =
                                      cardContext.findRenderObject()
                                          as RenderBox;
                                  unawaited(
                                    showNodeCard(
                                      context,
                                      anchor:
                                          box.localToGlobal(Offset.zero) &
                                          box.size,
                                      title: node['title'],
                                      state: state,
                                      meta: counts(node),
                                      recent: attempts == 0
                                          ? null
                                          : recentLabel(topic),
                                      current: isCurrent,
                                      onStudy: () => study(node),
                                    ),
                                  );
                                },
                              );
                            },
                          ),
                        },
                      ),
                    if (hasOccurrence &&
                        (entry is TopicEntry || entry is UnitEntry))
                      Padding(
                        padding: const EdgeInsets.only(left: 12, bottom: 16),
                        child: Text(
                          occurrenceLabel(
                            nodeOccurrence(historical, entry.node['id']),
                          ),
                          style: Theme.of(context).textTheme.labelMedium,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          if (widget.node == null &&
              CourseGroup.forKind(data['subject']['kind']) ==
                  CourseGroup.concursos)
            StudyPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Simulado CGU',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 8),
                  const Notice(
                    bool.fromEnvironment('STUDY_EXAM_FIXTURE')
                        ? '20 questões · 30 min'
                        : '170 itens · 5 horas',
                  ),
                  const SizedBox(height: 8),
                  ChunkyButton(
                    buttonKey: const Key('start-exam'),
                    onPressed: preparing ? null : startExam,
                    child: const Text('Começar simulado'),
                  ),
                ],
              ),
            ),
          if (entries.isEmpty && current?['topic_revision_id'] == null)
            const Notice('Novos conteúdos estão sendo preparados.'),
          if (widget.node == null) ...[
            const SectionLabel('Mais'),
            OutlinedButton(
              key: const Key('general-practice'),
              onPressed: preparing ? null : startGeneral,
              child: const Text('Prática geral'),
            ),
            const SizedBox(height: 16),
            StudyTile(
              title: 'Ver meu progresso',
              icon: symbol(
                context,
                CupertinoIcons.chart_bar,
                Icons.bar_chart_rounded,
              ),
              onTap: () => context.push('/progress/${widget.subject}'),
            ),
            StudyTile(
              key: const Key('open-stats'),
              title: 'Estatísticas',
              subtitle: 'XP por dia, acertos e conteúdos',
              icon: symbol(
                context,
                CupertinoIcons.graph_square,
                Icons.insights_rounded,
              ),
              onTap: () => context.push('/stats/${widget.subject}'),
            ),
            StudyTile(
              title: 'Histórico de respostas',
              icon: symbol(
                context,
                CupertinoIcons.clock,
                Icons.history_rounded,
              ),
              onTap: () => context.push('/history/${widget.subject}'),
            ),
          ],
        ],
      );
    },
  );
}

class TopicScreen extends StatefulWidget {
  const TopicScreen({
    super.key,
    required this.c,
    required this.subject,
    required this.topic,
  });
  final StudyController c;
  final String subject, topic;
  @override
  State<TopicScreen> createState() => _TopicScreenState();
}

class _TopicScreenState extends State<TopicScreen> {
  late Future<Json> future;
  bool busy = false;
  String? message;
  @override
  void initState() {
    super.initState();
    load();
    unawaited(snapshotActivity());
  }

  /// Reads the theory, then confirms the first-read XP from the server.
  Activity? activityBefore;
  Future<void> snapshotActivity() async {
    if (!widget.c.prefs.gamification) return;
    try {
      final a = await widget.c.activity();
      if (mounted && a != null && !a.fromCache) activityBefore = a;
    } catch (_) {
      /* No toast without a fresh baseline. */
    }
  }

  Future<void> openTheory(String item) async {
    final messenger = ScaffoldMessenger.of(context);
    final before = activityBefore;
    final completed = await context.push<bool>(
      '/theory/${widget.subject}/${widget.topic}/$item',
    );
    if (completed != true || !mounted || !widget.c.prefs.gamification) return;
    try {
      // The reader has already closed. Only the optional reward waits for ACK.
      await widget.c.syncAnswers();
      if (!mounted) return;
      final after = await widget.c.activity();
      if (!mounted || after == null || after.fromCache) return;
      activityBefore = after;
      if (before != null && after.theoryReads > before.theoryReads) {
        messenger.showSnackBar(
          SnackBar(
            behavior: SnackBarBehavior.floating,
            content: Row(
              spacing: 8,
              children: [
                const XpMark(size: 18, onBrand: true),
                const Expanded(child: Text('Teoria concluída · +15 XP')),
              ],
            ),
          ),
        );
      }
    } catch (_) {
      /* The read itself is already saved. */
    }
  }

  String get contentPath =>
      'subjects/${widget.subject}/topics/${widget.topic}/download';

  void load({bool refresh = false}) {
    future = widget.c.get('$contentPath?view=summary', refresh: refresh);
  }

  Future<void> start(String mode, {bool prepareOnly = false}) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      if (prepareOnly) {
        final epoch = widget.c.epoch;
        await widget.c.get(contentPath);
        if (!mounted || epoch != widget.c.epoch) return;
      }
      final session = await widget.c.prepare(
        widget.subject,
        widget.topic,
        mode,
      );
      if (mounted) {
        if (prepareOnly) {
          setState(
            () => message =
                'Teoria e prática salvas. Você pode responder offline; a correção chega ao sincronizar.',
          );
        } else {
          await context.push('/session/${session['id']}');
          if (mounted) setState(load);
        }
      }
    } catch (e) {
      if (mounted) setState(() => message = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => LoadView(
    title: 'Aprender',
    cached: () => widget.c.cachedContent('$contentPath?view=summary'),
    revalidate: () => setState(load),
    compact: true,
    future: future,
    retry: () => setState(() => load(refresh: true)),
    builder: (data) => StudyPage(
      title: 'Aprender',
      compact: true,
      children: [
        TopicHero(
          title: data['topic']['title'],
          questions:
              (data['question_count'] as num?)?.toInt() ??
              (data['questions'] as List?)?.length,
          theories: (data['theories'] as List).length,
        ),
        if (widget.c.cachedOffline)
          const Notice(
            'Versão salva neste aparelho. A correção requer conexão.',
          ),
        const SectionLabel('Teoria'),
        for (final theory in data['theories'] as List)
          StudyTile(
            key: Key('theory-${theory['item_id']}'),
            title: 'Ler teoria',
            subtitle: theory['summary'],
            subtitleMaxLines: 3,
            icon: symbol(
              context,
              CupertinoIcons.doc_text,
              Icons.article_outlined,
            ),
            onTap: () => openTheory(theory['item_id']),
          ),
        if ((data['theories'] as List).isEmpty)
          const Notice(
            'A teoria específica deste tópico está sendo preparada.',
          ),
        const SectionLabel('Prática'),
        ChunkyButton(
          buttonKey: const Key('start-practice'),
          onPressed: busy ? null : () => start('practice'),
          child: const Text('Praticar 10 questões'),
        ),
        ListenableBuilder(
          listenable: widget.c,
          builder: (context, _) => !widget.c.prefs.gamification
              ? const SizedBox.shrink()
              : Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    spacing: 4,
                    children: [
                      const XpMark(size: 14),
                      Text(
                        'Até +${XpRules.maxFor(10)} XP',
                        style: Theme.of(context).textTheme.labelMedium
                            ?.copyWith(
                              color: StudyPalette.of(context).xpInk,
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                    ],
                  ),
                ),
        ),
        const SizedBox(height: 8),
        OutlinedButton(
          key: const Key('start-diagnostic'),
          onPressed: busy ? null : () => start('diagnostic'),
          child: const Text('Fazer diagnóstico'),
        ),
        const Notice('Conhecimento prévio: 8 acertos em 10 questões.'),
        const SizedBox(height: 24),
        OutlinedButton(
          key: const Key('download-topic'),
          onPressed: busy ? null : () => start('practice', prepareOnly: true),
          child: const Text('Baixar para estudar offline'),
        ),
        if (message != null) Notice(message!),
        const SizedBox(height: 8),
        TextButton(
          onPressed: () => context.push('/progress/${widget.subject}'),
          child: const Text('Ver meu progresso'),
        ),
      ],
    ),
  );
}

class TheoryScreen extends StatefulWidget {
  const TheoryScreen({
    super.key,
    required this.c,
    required this.subject,
    required this.topic,
    required this.item,
  });
  final StudyController c;
  final String subject, topic, item;
  @override
  State<TheoryScreen> createState() => _TheoryScreenState();
}

class _TheoryScreenState extends State<TheoryScreen> {
  late Future<Json> future;
  bool busy = false;
  bool readerReady = false;
  String? error;
  @override
  void initState() {
    super.initState();
    load();
    unawaited(widget.c.entered('theory'));
  }

  String get contentPath =>
      'subjects/${widget.subject}/topics/${widget.topic}'
      '/download?view=lesson&item=${Uri.encodeQueryComponent(widget.item)}';

  void load({bool refresh = false}) {
    future = widget.c.get(contentPath, refresh: refresh);
  }

  @override
  Widget build(BuildContext context) => LoadView(
    future: future,
    title: 'Teoria',
    cached: () => widget.c.cachedContent(contentPath),
    revalidate: () => setState(load),
    compact: true,
    retry: () => setState(() => load(refresh: true)),
    builder: (data) {
      final theory = (data['theories'] as List)
          .cast<Json>()
          .where((t) => t['item_id'] == widget.item)
          .firstOrNull;
      if (theory == null) {
        return const Scaffold(
          body: Center(child: Text('Teoria indisponível.')),
        );
      }
      return Scaffold(
        appBar: AppBar(
          title: const Text('Teoria'),
          actions: [
            CommentsGate(
              c: widget.c,
              builder: (context) => IconButton(
                tooltip: 'Comentários após a leitura',
                onPressed: () =>
                    context.push('/comments/${widget.subject}/${widget.item}'),
                icon: const Icon(Icons.chat_bubble_outline),
              ),
            ),
          ],
        ),
        body: TheoryReader(
          key: const Key('theory-reader'),
          source: theory['body_markdown'],
          onReadinessChanged: (ready) {
            if (mounted && readerReady != ready) {
              setState(() => readerReady = ready);
            }
          },
        ),
        bottomNavigationBar: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (error != null) Notice(error!, error: true),
                ChunkyButton(
                  buttonKey: const Key('finish-theory'),
                  onPressed: busy || !readerReady
                      ? null
                      : () async {
                          setState(() => busy = true);
                          try {
                            await widget.c.readTheory(widget.subject, theory);
                            if (mounted) this.context.pop(true);
                          } catch (_) {
                            if (mounted) {
                              setState(
                                () => error =
                                    'Não foi possível salvar a leitura. Tente novamente.',
                              );
                            }
                          } finally {
                            if (mounted) setState(() => busy = false);
                          }
                        },
                  child: const Text('Concluir leitura'),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

class SessionScreen extends StatefulWidget {
  const SessionScreen({super.key, required this.c, required this.id});
  final StudyController c;
  final String id;
  @override
  State<SessionScreen> createState() => _SessionScreenState();
}

class _SessionScreenState extends State<SessionScreen> {
  Json? session, op;
  int position = 0;
  Object? selected;
  bool busy = false;
  String? error;
  int praiseIndex = 0;

  /// True only when the last slot was answered during this mount.
  bool finishedHere = false;
  SessionTally? tally;
  Json? topicBefore, topicAfter;

  /// Server-graded results of this session by slot (local or payload ACKs).
  final results = <String, bool>{};
  Json? activityBefore;
  Activity? activityAfter;

  bool get gamified => widget.c.prefs.gamification;
  int get sessionXp => results.values.where((v) => v).length * XpRules.correct;

  /// Consecutive correct answers ending at the latest graded slot.
  int get combo {
    var n = 0;
    for (var i = math.min(position, slots.length - 1); i >= 0; i--) {
      final r = results[slots[i]['id']];
      if (r == null) {
        if (i == position) continue;
        break;
      }
      if (!r) break;
      n++;
    }
    return n;
  }

  Future<void> recount() async {
    final owner = widget.c.owner;
    if (owner == null || session == null) return;
    final epoch = widget.c.epoch;
    final next = <String, bool>{};
    for (final slot in slots) {
      final saved = await widget.c.store.forSlot(owner, slot['id']);
      final ack = saved?['state'] == 'acked' ? saved!['ack'] : slot['ack'];
      if (ack is Map && ack['correct'] is bool) {
        next[slot['id']] = ack['correct'] as bool;
      }
    }
    if (!mounted || widget.c.owner != owner || widget.c.epoch != epoch) return;
    setState(() {
      results
        ..clear()
        ..addAll(next);
    });
  }

  String get _activityKey => 'activity-before/${widget.id}';

  /// XP/ofensiva when the session opened, to detect "lit today's ofensiva".
  Future<void> snapshotActivity() async {
    final owner = widget.c.owner;
    if (owner == null || !gamified) return;
    if (await widget.c.store.cached(owner, _activityKey) != null) return;
    try {
      final a = await widget.c.activity();
      if (a == null || a.fromCache || widget.c.owner != owner) return;
      await widget.c.store.cache(owner, _activityKey, {
        'today': a.today,
        'today_active': a.todayActive,
        'xp_today': a.xpToday,
      });
    } catch (_) {
      /* Without a snapshot the ofensiva mark simply does not light. */
    }
  }

  Future<void> loadActivityAfter() async {
    final owner = widget.c.owner;
    if (owner == null || !gamified) return;
    try {
      final before = await widget.c.store.cached(owner, _activityKey);
      final after = await widget.c.activity();
      if (!mounted || widget.c.owner != owner) return;
      setState(() {
        activityBefore = before;
        activityAfter = after == null || after.fromCache ? null : after;
      });
    } catch (_) {
      /* Optional. */
    }
  }

  int seenRewards = 0;

  /// Combo count whose stamp already played (it must not replay on remount).
  int stampedCombo = 0;
  @override
  void initState() {
    super.initState();
    load();
    widget.c.operationResult.addListener(onOperationResult);
    seenRewards = widget.c.rewardsVersion;
    widget.c.addListener(onRewards);
  }

  /// Answers accepted later (offline → sync) update results and the summary.
  void onRewards() {
    if (widget.c.rewardsVersion == seenRewards || session == null) return;
    seenRewards = widget.c.rewardsVersion;
    if (position >= slots.length) {
      unawaited(summarize());
      unawaited(loadActivityAfter());
    }
  }

  String get _beforeKey => 'topic-before/${widget.id}';

  /// Topic state when the session opened, kept per owner+session for resumes.
  Future<void> snapshotTopic() async {
    final owner = widget.c.owner;
    final s = session;
    if (owner == null || s == null || s['topic_revision_id'] == null) return;
    if (await widget.c.store.cached(owner, _beforeKey) != null) return;
    try {
      final progress = await widget.c.get(
        'subjects/${s['subject_id']}/progress',
      );
      if (widget.c.owner != owner || widget.c.cachedOffline) return;
      final topic = (progress['topics'] as List).cast<Json>().where(
        (t) => t['topic_revision_id'] == s['topic_revision_id'],
      );
      await widget.c.store.cache(owner, _beforeKey, {
        'topic': topic.isEmpty ? null : topic.first,
      });
    } catch (_) {
      /* No snapshot: the summary simply omits the before value. */
    }
  }

  /// Counts only server-accepted results: local ACKs and payload ACKs.
  Future<void> summarize() async {
    final owner = widget.c.owner;
    final s = session;
    if (owner == null || s == null) return;
    final epoch = widget.c.epoch;
    var correct = 0, graded = 0, pending = 0;
    try {
      for (final slot in slots) {
        final saved = await widget.c.store.forSlot(owner, slot['id']);
        final ack = saved?['state'] == 'acked' ? saved!['ack'] : slot['ack'];
        if (ack is Map && ack['correct'] is bool) {
          graded++;
          if (ack['correct'] == true) correct++;
        } else if (saved?['state'] == 'queued') {
          pending++;
        }
      }
    } catch (_) {
      // Unknown results are shown as awaiting correction, never as wrong.
      pending = slots.length - graded;
    }
    if (!mounted || widget.c.owner != owner || widget.c.epoch != epoch) return;
    setState(
      () => tally = SessionTally(
        total: slots.length,
        correct: correct,
        graded: graded,
        pending: pending,
      ),
    );
    if (s['topic_revision_id'] == null) return;
    try {
      final before = await widget.c.store.cached(owner, _beforeKey);
      final progress = await widget.c.get(
        'subjects/${s['subject_id']}/progress',
      );
      if (!mounted || widget.c.owner != owner || widget.c.epoch != epoch) {
        return;
      }
      final topic = (progress['topics'] as List).cast<Json>().where(
        (t) => t['topic_revision_id'] == s['topic_revision_id'],
      );
      setState(() {
        topicBefore = before?['topic'] as Json?;
        topicAfter = topic.isEmpty ? null : topic.first;
      });
    } catch (_) {
      /* Progress is optional decoration of the summary. */
    }
  }

  @override
  void dispose() {
    widget.c.operationResult.removeListener(onOperationResult);
    widget.c.removeListener(onRewards);
    super.dispose();
  }

  Future<void> load() async {
    final owner = widget.c.owner;
    if (owner == null) return;
    final epoch = widget.c.epoch;
    bool current() =>
        mounted && widget.c.owner == owner && widget.c.epoch == epoch;
    final value = await widget.c.store.cached(owner, 'session/${widget.id}');
    if (!current()) return;
    if (value == null) {
      setState(() => error = 'Esta prática não está salva neste aparelho.');
      return;
    }
    final slots = (value['slots'] as List).cast<Json>();
    var index = 0;
    for (; index < slots.length; index++) {
      final saved = await widget.c.store.forSlot(owner, slots[index]['id']);
      if (!current()) return;
      if (saved == null && slots[index]['ack'] == null) break;
    }
    if (current()) {
      setState(() {
        session = value;
        position = index;
      });
      unawaited(widget.c.entered(value['mode']));
      unawaited(recount());
      if (index >= slots.length) {
        unawaited(summarize());
      } else {
        unawaited(snapshotTopic());
        unawaited(snapshotActivity());
      }
      await refreshAck();
    }
  }

  Future<void> refreshAck() async {
    final owner = widget.c.owner;
    if (owner == null || session == null || position >= slots.length) return;
    final epoch = widget.c.epoch;
    final index = position;
    final sessionId = session!['id'];
    final value = await widget.c.store.forSlot(owner, slots[index]['id']);
    if (mounted &&
        widget.c.owner == owner &&
        widget.c.epoch == epoch &&
        position == index &&
        session?['id'] == sessionId) {
      if (op != null && (value == null || op!['state'] != 'queued')) return;
      setState(() => op = value);
      if (value?['state'] == 'acked' && value?['ack']?['correct'] is bool) {
        results[slots[index]['id']] = value!['ack']['correct'] as bool;
      }
    }
  }

  void onOperationResult() {
    final value = widget.c.operationResult.value;
    if (session == null ||
        value?['kind'] != 'attempt' ||
        value?['body']['session_id'] != widget.id) {
      return;
    }
    final slot = value!['slot_id'] as String;
    if (position < slots.length && slots[position]['id'] == slot) {
      showOperation(value);
    } else if (value['state'] == 'acked') {
      setState(() => results[slot] = value['ack']['correct'] as bool);
    } else if (position >= slots.length) {
      unawaited(summarize());
    }
  }

  void showOperation(Json value) {
    final previous = op;
    // A fast ACK can arrive before the submit continuation gets its queued row.
    if (previous?['event_id'] == value['event_id'] &&
        previous?['state'] != 'queued') {
      return;
    }
    final graded = value['state'] == 'acked';
    final correct = graded && value['ack']['correct'] == true;
    setState(() {
      op = value;
      if (graded) {
        results[slots[position]['id']] = correct;
        if (correct) {
          praiseIndex += 1 + DateTime.now().microsecond % (praise.length - 1);
        }
      }
    });
    if (graded) {
      unawaited(
        correct
            ? HapticFeedback.successNotification()
            : HapticFeedback.warningNotification(),
      );
    }
  }

  List<Json> get slots => (session!['slots'] as List).cast<Json>();
  Future<void> submit() async {
    if (busy || selected == null || op != null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.c.answer(
        session!,
        slots[position],
        selected!,
      );
      if (mounted) showOperation(result);
    } catch (_) {
      if (mounted) {
        setState(
          () =>
              error = 'Não foi possível salvar sua resposta. Tente novamente.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void next() {
    if (busy ||
        position >= slots.length ||
        (op == null && slots[position]['ack'] == null)) {
      return;
    }
    setState(() {
      position++;
      op = null;
      selected = null;
      error = null;
      if (position >= slots.length) finishedHere = true;
    });
    if (position >= slots.length) {
      if (gamified && !MediaQuery.disableAnimationsOf(context)) {
        unawaited(HapticFeedback.heavyImpact());
      }
      unawaited(summarize());
      unawaited(loadActivityAfter());
      return;
    }
    unawaited(refreshAck());
  }

  Future<void> feedback() async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      useRootNavigator: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (context) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(16),
        children: [
          const SectionLabel('O que dificultou esta questão?'),
          for (final item in {
            'content_gap': 'Ainda não aprendi este conteúdo',
            'misread': 'Interpretei o enunciado errado',
            'calculation': 'Errei o cálculo',
            'memory': 'Não lembrei na hora',
            'uncertain': 'Fiquei em dúvida',
          }.entries)
            ListTile(
              title: Text(item.value),
              onTap: () => Navigator.of(context).pop(item.key),
            ),
        ],
      ),
    );
    if (picked != null && op != null) {
      await widget.c.feedback(op!['event_id'], picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (session == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Prática')),
        body: Center(
          child: error == null
              ? const CircularProgressIndicator.adaptive()
              : Text(error!),
        ),
      );
    }
    if (position >= slots.length) {
      final summary = tally;
      if (summary == null) {
        final p = StudyPalette.of(context);
        return Scaffold(
          backgroundColor: p.brandHeroEnd,
          appBar: AppBar(
            backgroundColor: p.brandHeroEnd,
            foregroundColor: p.onBrand,
            systemOverlayStyle: SystemUiOverlayStyle.light,
            leading: IconButton(
              tooltip: 'Fechar',
              icon: Icon(symbol(context, CupertinoIcons.xmark, Icons.close)),
              onPressed: () => context.pop(),
            ),
          ),
          body: Center(
            child: CircularProgressIndicator.adaptive(
              valueColor: AlwaysStoppedAnimation(p.onBrand),
            ),
          ),
        );
      }
      final xp = summary.pending == 0
          ? XpRules.session(
              total: summary.total,
              graded: summary.graded,
              correct: summary.correct,
            )
          : null;
      final after = activityAfter;
      final before = activityBefore;
      final litToday =
          after != null &&
          before != null &&
          before['today'] == after.today &&
          before['today_active'] == false &&
          after.todayActive;
      final goalReached =
          after != null &&
          before != null &&
          before['today'] == after.today &&
          (before['xp_today'] as num) < widget.c.prefs.goal &&
          after.xpToday >= widget.c.prefs.goal;
      final p = StudyPalette.of(context);
      return SessionSummary(
        tally: summary,
        celebrate: finishedHere,
        before: topicBefore,
        after: topicAfter,
        stars: gamified,
        confetti:
            gamified &&
            (summary.stars == 3 ||
                topicChange(topicBefore, topicAfter) == 'Tópico dominado' ||
                goalReached),
        reward: gamified && xp != null
            ? [
                Expanded(
                  child: BrandStatTile(
                    label: 'XP',
                    value: xp,
                    prefix: '+',
                    icon: Icons.circle,
                    mark: const XpMark(onBrand: true),
                    iconColor: p.xpOnBrand,
                    animate:
                        finishedHere &&
                        !MediaQuery.disableAnimationsOf(context),
                    delay: 2,
                  ),
                ),
              ]
            : null,
        extra: gamified && litToday
            ? DecoratedBox(
                decoration: ShapeDecoration(
                  color: p.brandDeep.withValues(alpha: .55),
                  shape: RoundedSuperellipseBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    spacing: 12,
                    children: [
                      OfensivaIgnite(
                        days: after.streak,
                        size: 56,
                        caption: false,
                        animate:
                            finishedHere &&
                            !MediaQuery.disableAnimationsOf(context),
                      ),
                      Expanded(
                        child: Text(
                          after.streak == 1
                              ? 'Você começou uma ofensiva! Estude amanhã para chegar a 2 dias.'
                              : 'Ofensiva de ${after.streak} dias! Volte amanhã para continuar.',
                          style: Theme.of(
                            context,
                          ).textTheme.titleMedium?.copyWith(color: p.onBrand),
                        ),
                      ),
                    ],
                  ),
                ),
              )
            : null,
        onProgress: () => context.go(
          '/progress/${session!['subject_id']}${session!['topic_revision_id'] == null ? '' : '?topic=${session!['topic_revision_id']}'}',
        ),
        onBack: Navigator.of(context).canPop() ? () => context.pop() : null,
      );
    }
    final slot = slots[position];
    final q = slot['question'] as Json;
    final section = session!['mode'] as String;
    final ack = op?['ack'] ?? slot['ack'];
    final answered = op != null || ack != null;
    // While the submission is in flight, a queued row is not "offline yet":
    // stay neutral until the request resolves (ACK, queue or rejection).
    final kind = !answered || (busy && ack == null)
        ? FeedbackKind.idle
        : op?['state'] == 'rejected'
        ? FeedbackKind.rejected
        : ack == null
        ? FeedbackKind.pending
        : ack['correct'] == true
        ? FeedbackKind.correct
        : FeedbackKind.incorrect;
    final correctAnswer = ack == null
        ? null
        : ack['correct_answer'] is bool
        ? (ack['correct_answer'] == true ? 'Certo' : 'Errado')
        : ack['correct_answer'] is String
        ? ack['correct_answer'] as String
        : null;
    final modeLabel = session!['mode'] == 'diagnostic'
        ? 'Diagnóstico'
        : session!['mode'] == 'review'
        ? 'Revisão'
        : 'Prática';
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        actions: [
          IconButton(
            tooltip: 'Estatísticas dos tópicos',
            key: const Key('question-statistics'),
            onPressed: () => unawaited(
              showTopicStatistics(
                context,
                widget.c,
                subject: session!['subject_id'],
                title: 'Tópicos desta questão',
                item: q['item_id'],
              ),
            ),
            icon: Icon(
              symbol(
                context,
                CupertinoIcons.chart_bar,
                Icons.bar_chart_rounded,
              ),
            ),
          ),
        ],
        title: Row(
          children: [
            Expanded(
              child: SegmentedProgress(
                total: slots.length,
                done: position + (answered ? 1 : 0),
                label:
                    '$modeLabel · questão ${position + 1} de ${slots.length}',
              ),
            ),
            const SizedBox(width: 12),
            if (gamified)
              SessionXpCounter(xp: sessionXp)
            else
              Text(
                '${position + 1}/${slots.length}',
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            const SizedBox(width: 16),
          ],
        ),
        leading: IconButton(
          tooltip: 'Fechar',
          icon: Icon(symbol(context, CupertinoIcons.xmark, Icons.close)),
          onPressed: () => context.pop(),
        ),
      ),
      body: StudyFadeSwitch(
        child: ListView(
          key: ValueKey('question-$position'),
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${modeLabel.toUpperCase()} · ${position + 1} DE ${slots.length}',
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      letterSpacing: 1.2,
                      color: StudyPalette.of(context).brandInk,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                if (gamified && combo >= 3)
                  ComboBadge(
                    count: combo,
                    stamp: combo != stampedCombo,
                    onStamped: () => stampedCombo = combo,
                  ),
              ],
            ),
            const SizedBox(height: 10),
            QuestionStem(stem: q['stem'], section: section),
            for (final option
                in q['format'] == 'CE'
                    ? [
                        {'id': true, 'text': 'Certo'},
                        {'id': false, 'text': 'Errado'},
                      ]
                    : (q['options'] as List))
              AnswerChoice(
                key: Key('answer-${option['id']}'),
                section: section,
                verdict: ack == null ? null : ack['correct'] as bool?,
                isCorrectAnswer:
                    ack != null && ack['correct_answer'] == option['id'],
                text: q['format'] == 'CE'
                    ? option['text']
                    : '${option['id']}. ${option['text']}',
                selected:
                    selected == option['id'] ||
                    (selected == null &&
                        op?['body']?['answer'] != null &&
                        op!['body']['answer'] == option['id']),
                onTap: answered || busy
                    ? null
                    : () {
                        setState(() => selected = option['id']);
                        unawaited(HapticFeedback.selectionClick());
                      },
              ),
            if (ack != null) ...[
              if (ack['stale_evidence'] == true ||
                  slot['current_evidence_valid'] == false)
                const Notice(
                  'Este conteúdo mudou. A resposta permanece no histórico, mas não conta para o domínio atual.',
                ),
              Wrap(
                spacing: 8,
                children: [
                  CommentsGate(
                    c: widget.c,
                    builder: (context) => TextButton.icon(
                      key: const Key('question-comments'),
                      icon: Icon(
                        symbol(
                          context,
                          CupertinoIcons.chat_bubble_2,
                          Icons.forum_outlined,
                        ),
                      ),
                      onPressed: () => context.push(
                        '/comments/${session!['subject_id']}/${q['item_id']}',
                      ),
                      label: const Text('Comentários'),
                    ),
                  ),
                  if (ack['correct'] == false)
                    TextButton.icon(
                      key: const Key('mistake-feedback'),
                      icon: Icon(
                        symbol(
                          context,
                          CupertinoIcons.question_circle,
                          Icons.help_outline_rounded,
                        ),
                      ),
                      onPressed: feedback,
                      label: const Text('O que eu errei?'),
                    ),
                ],
              ),
            ],
            if (error != null) Notice(error!, error: true),
          ],
        ),
      ),
      bottomNavigationBar: FeedbackPanel(
        kind: kind,
        praiseIndex: praiseIndex,
        correctAnswer: correctAnswer,
        trailing: gamified && kind == FeedbackKind.correct
            ? const XpChip(xp: XpRules.correct)
            : null,
        action: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (ack != null)
              AnswerExplanationButton(
                data: AnswerExplanationData(
                  question: q,
                  section: section,
                  acknowledgment: Map<String, dynamic>.from(ack as Map),
                  selectedAnswer:
                      selected ?? op?['body']?['answer'] ?? slot['answer'],
                ),
              ),
            ChunkyButton(
              buttonKey: Key(answered ? 'next-question' : 'confirm-answer'),
              onPressed: busy
                  ? null
                  : answered
                  ? next
                  : selected == null
                  ? null
                  : submit,
              child: busy && ack == null
                  ? const SizedBox.square(
                      dimension: 22,
                      child: CircularProgressIndicator.adaptive(
                        strokeWidth: 2.5,
                      ),
                    )
                  : Text(answered ? 'Continuar' : 'Confirmar resposta'),
            ),
          ],
        ),
      ),
    );
  }
}

class ProgressScreen extends StatefulWidget {
  const ProgressScreen({
    super.key,
    required this.c,
    required this.subject,
    this.focusTopic,
  });
  final StudyController c;
  final String subject;
  final String? focusTopic;
  @override
  State<ProgressScreen> createState() => _ProgressScreenState();
}

class _ProgressScreenState extends State<ProgressScreen> {
  late Future<Json> future;
  String? filter;
  int visible = 20;
  Future<Json> readProgress({bool refresh = false}) async {
    final owner = widget.c.owner;
    final epoch = widget.c.epoch;
    final progress = await widget.c.get(
      'subjects/${widget.subject}/progress',
      refresh: refresh,
    );
    final tree = owner == null
        ? null
        : await widget.c.store.cached(owner, 'subjects/${widget.subject}/tree');
    if (widget.c.owner != owner || widget.c.epoch != epoch) {
      throw AccountChanged();
    }
    // Only use curriculum context from the same published release.
    return {
      ...progress,
      'curriculum':
          tree != null &&
              tree['release_id'] is String &&
              tree['release_id'] == progress['release_id']
          ? tree
          : null,
    };
  }

  void load({bool refresh = false}) {
    future = readProgress(refresh: refresh);
  }

  @override
  void initState() {
    super.initState();
    load();
    unawaited(widget.c.entered('progress'));
  }

  @override
  Widget build(BuildContext context) => LoadView(
    title: 'Meu progresso',
    future: future,
    retry: () => setState(() => load(refresh: true)),
    builder: (data) {
      final topics = (data['topics'] as List).cast<Json>();
      final selected =
          filter ?? defaultProgressFilter(topics, focus: widget.focusTopic);
      final shown = topics.where((t) => inProgressFilter(t, selected)).toList()
        ..sort((a, b) {
          if (a['topic_revision_id'] == b['topic_revision_id']) return 0;
          if (a['topic_revision_id'] == widget.focusTopic) return -1;
          if (b['topic_revision_id'] == widget.focusTopic) return 1;
          return '${a['title']}'.compareTo('${b['title']}');
        });
      final nodes =
          (data['curriculum']?['nodes'] as List?)?.cast<Json>() ?? <Json>[];
      final groups = <String, List<Json>>{};
      final labels = <String, String>{};
      for (final topic in shown.take(visible)) {
        final chapter = chapterForTopic(
          nodes,
          topic['topic_revision_id'],
          data['curriculum']?['subject']?['title'] ?? '',
        );
        final id = chapter?['id'] as String? ?? '__all__';
        labels[id] = chapter?['title'] ?? 'Conteúdos';
        groups.putIfAbsent(id, () => []).add(topic);
      }
      return StudyPage(
        title: 'Meu progresso',
        actions: [
          if (!Navigator.of(context).canPop())
            IconButton(
              key: const Key('progress-home'),
              tooltip: 'Voltar para estudar',
              onPressed: () => context.go('/study'),
              icon: Icon(
                symbol(context, CupertinoIcons.house, Icons.home_outlined),
              ),
            ),
          IconButton(
            tooltip: 'Atualizar progresso',
            onPressed: () => setState(() => load(refresh: true)),
            icon: Icon(symbol(context, CupertinoIcons.refresh, Icons.refresh)),
          ),
        ],
        children: [
          MasteryOverview(topics: topics),
          const SectionLabel('Conteúdos'),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final label in ['Em estudo', 'Dominados', 'Todos'])
                ChoiceChip(
                  label: Text(label),
                  selected: selected == label,
                  onSelected: (_) => setState(() {
                    filter = label;
                    visible = 20;
                  }),
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (widget.c.cachedOffline)
            const Notice(
              'Progresso salvo. Respostas pendentes ainda não foram consideradas.',
            ),
          if (shown.isEmpty)
            StudyEmptyState(
              title: selected == 'Dominados'
                  ? 'O domínio vem com a prática'
                  : 'Um conteúdo de cada vez',
              description: selected == 'Dominados'
                  ? 'Os conteúdos dominados aparecerão aqui após suas tentativas válidas.'
                  : 'Explore o programa para começar a acompanhar seus estudos.',
              icon: symbol(
                context,
                CupertinoIcons.book,
                Icons.menu_book_outlined,
              ),
              action: TextButton(
                onPressed: () => context.push('/subject/${widget.subject}'),
                child: const Text('Escolher conteúdo'),
              ),
            ),
          for (final entry in groups.entries) ...[
            SectionLabel(labels[entry.key]!),
            for (final topic in entry.value)
              StudyTile(
                key: Key('progress-${topic['topic_revision_id']}'),
                title: topic['title'] ?? 'Conteúdo',
                subtitle: (topic['valid_attempts'] ?? 0) == 0
                    ? 'Sem tentativas ainda'
                    : '${topic['last10_correct'] ?? 0}/${(topic['valid_attempts'] ?? 0) > 10 ? 10 : topic['valid_attempts']} acertos recentes',
                footer: learnerState(topic) == 'Sem tentativas'
                    ? null
                    : Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          StatusPill(
                            learnerState(topic),
                            active:
                                topic['mastered'] == true ||
                                topic['learned'] == true,
                          ),
                          if (topic['theory_read'] == true)
                            const Text('Teoria lida'),
                          if (topic['practice_completed'] == true)
                            const Text('Prática concluída'),
                        ],
                      ),
                onTap: () => context.push(
                  '/topic/${widget.subject}/${topic['topic_revision_id']}',
                ),
              ),
          ],
          if (shown.length > visible)
            TextButton(
              onPressed: () => setState(() => visible += 20),
              child: Text('Mostrar mais conteúdos (${shown.length - visible})'),
            ),
        ],
      );
    },
  );
}

class ReviewsScreen extends StatefulWidget {
  const ReviewsScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<ReviewsScreen> createState() => _ReviewsScreenState();
}

class _ReviewsScreenState extends State<ReviewsScreen> {
  late Future<Json> future;
  final keys = <String, GlobalKey<ReviewTileState>>{};

  /// Due counts by subject; missing = still loading, -1 = failed.
  final counts = <String, int>{};
  void load() {
    future = widget.c.get('subjects');
  }

  @override
  void initState() {
    super.initState();
    load();
    unawaited(widget.c.entered('review'));
  }

  @override
  Widget build(BuildContext context) => LoadView(
    title: 'Revisões',
    compact: false,
    future: future,
    retry: () => setState(load),
    builder: (data) {
      final subjects = (data['subjects'] as List).cast<Json>();
      final known = subjects.every((s) => counts.containsKey(s['id']));
      final failed = counts.values.any((n) => n < 0);
      final total = counts.values.where((n) => n > 0).fold(0, (a, b) => a + b);
      final first = subjects
          .where((s) => (counts[s['id']] ?? 0) > 0)
          .firstOrNull;
      return StudyPage(
        title: 'Revisões',
        children: [
          ReviewHero(
            total: total,
            complete: known,
            failed: failed,
            onStart: first == null
                ? null
                : () => keys[first['id']]?.currentState?.start(),
          ),
          if (subjects.isNotEmpty) const SectionLabel('Por percurso'),
          for (final s in subjects)
            ReviewTile(
              key: keys.putIfAbsent(s['id'], GlobalKey<ReviewTileState>.new),
              c: widget.c,
              subject: s,
              onCount: (n) {
                if (mounted && counts[s['id']] != n) {
                  setState(() => counts[s['id']] = n);
                }
              },
            ),
        ],
      );
    },
  );
}

class ReviewTile extends StatefulWidget {
  const ReviewTile({
    super.key,
    required this.c,
    required this.subject,
    this.onCount,
  });
  final StudyController c;
  final Json subject;

  /// Due count once known (-1 when the request failed).
  final ValueChanged<int>? onCount;
  @override
  State<ReviewTile> createState() => ReviewTileState();
}

class ReviewTileState extends State<ReviewTile> {
  late Future<Json> future;
  bool busy = false;
  String? error;
  bool visible = true;
  int? seenResume;
  int seenRewards = 0;
  @override
  void initState() {
    super.initState();
    seenRewards = widget.c.rewardsVersion;
    widget.c.addListener(rewardsChanged);
    fetch();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final wasVisible = visible;
    visible = TickerMode.valuesOf(context).enabled;
    final signal = context
        .dependOnInheritedWidgetOfExactType<StudyRecovery>()
        ?.notifier
        ?.value;
    if (visible &&
        (!wasVisible || (seenResume != null && signal != seenResume))) {
      seenRewards = widget.c.rewardsVersion;
      fetch();
    } else {
      rewardsChanged();
    }
    seenResume = signal;
  }

  void rewardsChanged() {
    if (visible && seenRewards != widget.c.rewardsVersion) {
      seenRewards = widget.c.rewardsVersion;
      if (mounted) setState(fetch);
    }
  }

  @override
  void dispose() {
    widget.c.removeListener(rewardsChanged);
    super.dispose();
  }

  void fetch() {
    future = widget.c.reviewCount(widget.subject['id']);
    future.then(
      (v) => widget.onCount?.call(v['count'] as int),
      onError: (_) {
        widget.onCount?.call(-1);
      },
    );
  }

  Future<void> start() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final session = await widget.c.prepare(
        widget.subject['id'],
        null,
        'review',
      );
      if (mounted) await context.push('/session/${session['id']}');
      if (mounted) setState(fetch);
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Json>(
    future: future,
    builder: (context, s) {
      final n = s.data?['count'] as int?;
      return Column(
        children: [
          StudyTile(
            title: widget.subject['title'],
            icon: symbol(context, CupertinoIcons.arrow_clockwise, Icons.replay),
            subtitle: n == null
                ? s.hasError
                      ? 'Não foi possível consultar revisões.'
                      : 'Consultando revisões…'
                : n == 0
                ? 'Em dia · nenhuma revisão pendente.'
                : '$n ${n == 1 ? 'questão' : 'questões'} para revisar',
            onTap: n == null || n == 0 || busy ? null : start,
          ),
          if (error != null) Notice(error!, error: true),
        ],
      );
    },
  );
}

class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  late Future<int> pending;
  late Future<List<Json>> sessions, exams;
  Activity? activity;
  bool visible = true;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final active = TickerMode.valuesOf(context).enabled;
    if (active && !visible) {
      load();
      rewardsChangedOnReturn();
    }
    visible = active;
  }

  void rewardsChangedOnReturn() {
    if (seenRewards == widget.c.rewardsVersion) return;
    seenRewards = widget.c.rewardsVersion;
    unawaited(loadActivity());
  }

  @override
  void initState() {
    super.initState();
    load();
    widget.c.addListener(refresh);
    unawaited(widget.c.entered('settings'));
    unawaited(loadActivity());
    seenRewards = widget.c.rewardsVersion;
    widget.c.addListener(rewardsChanged);
  }

  void load() {
    final owner = widget.c.owner;
    pending = owner == null
        ? Future.value(0)
        : widget.c.store.pendingCount(owner);
    sessions = owner == null
        ? Future.value([])
        : widget.c.store.studySummaries(owner, exams: false);
    exams = owner == null
        ? Future.value([])
        : widget.c.store.studySummaries(owner, exams: true);
  }

  Future<void> loadActivity() async {
    final owner = widget.c.owner;
    Activity? value;
    try {
      value = await widget.c.activity();
    } catch (_) {
      value = null;
    }
    if (mounted && widget.c.owner == owner) setState(() => activity = value);
  }

  int seenRewards = 0;
  void rewardsChanged() {
    if (visible) rewardsChangedOnReturn();
  }

  void refresh() {
    if (!mounted || !visible) return;
    final owner = widget.c.owner;
    setState(() {
      pending = owner == null
          ? Future.value(0)
          : widget.c.store.pendingCount(owner);
    });
  }

  @override
  void dispose() {
    widget.c.removeListener(refresh);
    widget.c.removeListener(rewardsChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.c.owner == null) return const SizedBox();
    final prefs = widget.c.prefs;
    final a = prefs.gamification ? activity : null;
    final t = Theme.of(context).textTheme;
    final p = StudyPalette.of(context);
    return StudyPage(
      title: 'Conta',
      children: [
        ProfileHero(email: widget.c.auth.email, activity: a),
        const SectionLabel('Estudo'),
        if (widget.c.auth.supportsStudySetup)
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Meu caminho de estudo'),
              subtitle: const Text('Alterar objetivo, concursos e matérias'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/study-preferences'),
            ),
          ),
        StudyPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 12,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 2,
                      children: [
                        Text('Recompensas', style: t.titleMedium),
                        Text(
                          'XP, ofensiva, meta diária e celebrações.',
                          style: t.bodyMedium?.copyWith(
                            color: Theme.of(
                              context,
                            ).colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Switch.adaptive(
                    key: const Key('gamification-switch'),
                    value: prefs.gamification,
                    activeTrackColor: p.brand,
                    onChanged: (v) => widget.c.updatePrefs(
                      (old) => old.copyWith(gamification: v),
                    ),
                  ),
                ],
              ),
              // Compare path styles on device (debug builds only; release = Cartões).
              if (kDebugMode) ...[
                Text('Estilo do percurso (teste)', style: t.titleMedium),
                SizedBox(
                  width: double.infinity,
                  child: SegmentedButton<String>(
                    key: const Key('path-style'),
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(value: 'fluxo', label: Text('Fluxo')),
                      ButtonSegment(value: 'trilha', label: Text('Trilha')),
                      ButtonSegment(value: 'cartoes', label: Text('Cartões')),
                    ],
                    selected: {prefs.pathStyle},
                    onSelectionChanged: (v) => widget.c.updatePrefs(
                      (old) => old.copyWith(pathStyle: v.first),
                    ),
                  ),
                ),
              ],
              if (prefs.gamification)
                DailyGoalPicker(
                  goal: prefs.goal,
                  xpToday: a?.xpToday,
                  onChanged: (v) =>
                      widget.c.updatePrefs((old) => old.copyWith(goal: v)),
                ),
            ],
          ),
        ),
        const SectionLabel('Sessões salvas'),
        FutureBuilder<List<Json>>(
          future: sessions,
          builder: (context, s) => (s.data ?? []).isEmpty
              ? const _EmptyCard('Nenhuma prática salva neste aparelho.')
              : Column(
                  children: [
                    for (final session in s.data ?? [])
                      StudyTile(
                        key: Key('saved-session-${session['id']}'),
                        title: session['mode'] == 'diagnostic'
                            ? 'Diagnóstico salvo'
                            : 'Prática salva',
                        subtitle: 'Continue de onde parou.',
                        onTap: () => context.push('/session/${session['id']}'),
                      ),
                  ],
                ),
        ),
        const SectionLabel('Simulados salvos'),
        FutureBuilder<List<Json>>(
          future: exams,
          builder: (context, s) => (s.data ?? []).isEmpty
              ? const _EmptyCard('Nenhum simulado salvo neste aparelho.')
              : Column(
                  children: [
                    for (final exam in s.data ?? [])
                      StudyTile(
                        title: exam['finished'] == 1
                            ? 'Resultado do simulado'
                            : 'Retomar simulado',
                        subtitle: 'O prazo continua correndo.',
                        onTap: () => context.push('/exam/${exam['id']}'),
                      ),
                  ],
                ),
        ),
        const SectionLabel('Sincronização'),
        StudyPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 12,
            children: [
              FutureBuilder<int>(
                future: pending,
                builder: (context, s) {
                  // Only claim "all sent" once the queue was actually read.
                  final n = s.data;
                  return Text(
                    n == null
                        ? 'Verificando atividades…'
                        : n == 0
                        ? 'Tudo sincronizado'
                        : n == 1
                        ? '1 atividade aguardando envio'
                        : '$n atividades aguardando envio',
                    style: t.titleMedium,
                  );
                },
              ),
              if (widget.c.syncError != null)
                Text(
                  widget.c.syncError!,
                  style: t.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.error,
                  ),
                ),
              if (widget.c.metricsError != null)
                _MetricsNotice(
                  text: widget.c.metricsError!,
                  onManage: () => context.push('/devices'),
                ),
              OutlinedButton(
                key: const Key('manual-sync'),
                onPressed: widget.c.syncing ? null : widget.c.sync,
                child: Text(
                  widget.c.syncing ? 'Sincronizando…' : 'Sincronizar agora',
                ),
              ),
            ],
          ),
        ),
        const SectionLabel('Dados e aparelhos'),
        StudyTile(
          title: 'Aparelhos de métricas',
          subtitle: 'Até 8 aparelhos ativos por conta.',
          icon: symbol(
            context,
            CupertinoIcons.device_phone_portrait,
            Icons.smartphone_outlined,
          ),
          onTap: () => context.push('/devices'),
        ),
        _CardExpansion(
          title: 'Sobre os dados de uso',
          icon: symbol(context, CupertinoIcons.info, Icons.info_outline),
          text:
              'Dados de uso e falhas são enviados periodicamente. Respostas pendentes ficam guardadas para esta conta neste aparelho. XP e ofensiva são calculados no servidor a partir das suas respostas e leituras, só para você; a meta diária e a chave de recompensas valem para este aparelho.',
        ),
        CommentsGate(
          c: widget.c,
          builder: (context) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SectionLabel('Comunidade'),
              StudyTile(
                key: const Key('open-blocked'),
                title: 'Autores bloqueados',
                subtitle:
                    'Veja e desbloqueie quem você bloqueou nos comentários.',
                icon: symbol(
                  context,
                  CupertinoIcons.person_crop_circle_badge_xmark,
                  Icons.block,
                ),
                onTap: () => context.push('/blocked'),
              ),
              _LinkTile(
                key: const Key('open-rules'),
                title: 'Regras da comunidade',
                subtitle: 'O que é permitido nos comentários.',
                icon: symbol(
                  context,
                  CupertinoIcons.doc_text,
                  Icons.rule_outlined,
                ),
                uri: StudyLinks.rules,
              ),
            ],
          ),
        ),
        const SectionLabel('Ajuda e privacidade'),
        _LinkTile(
          key: const Key('open-contact'),
          title: 'Fale conosco',
          subtitle: StudyLinks.contactAddress,
          icon: symbol(context, CupertinoIcons.mail, Icons.mail_outline),
          uri: StudyLinks.contact,
        ),
        _LinkTile(
          key: const Key('open-support'),
          title: 'Central de ajuda',
          subtitle: 'Dúvidas frequentes e contato com o suporte.',
          icon: symbol(
            context,
            CupertinoIcons.question_circle,
            Icons.help_outline,
          ),
          uri: StudyLinks.support,
        ),
        _LinkTile(
          key: const Key('open-privacy'),
          title: 'Política de privacidade',
          subtitle: 'Quais dados o app trata e seus direitos.',
          icon: symbol(context, CupertinoIcons.lock, Icons.lock_outline),
          uri: StudyLinks.privacy,
        ),
        if (widget.c.auth.usesApple && ios(context))
          StudyTile(
            key: const Key('open-deletion'),
            title: 'Excluir conta',
            subtitle: 'Excluir sua conta e os dados dela, no site e no app.',
            icon: symbol(context, CupertinoIcons.trash, Icons.delete_outline),
            onTap: () => context.push('/account/delete'),
          )
        else
          _LinkTile(
            key: const Key('open-deletion'),
            title: 'Excluir conta',
            subtitle: 'Abre a página de exclusão no site',
            icon: symbol(context, CupertinoIcons.trash, Icons.delete_outline),
            uri: StudyLinks.deletion,
          ),
        const SizedBox(height: 18),
        const SizedBox(height: 14),
        _LogoutRow(onTap: widget.c.auth.logout),
        const SizedBox(height: 24),
      ],
    );
  }
}

/// Row that opens a page of the NoFluxo site in the browser.
class _LinkTile extends StatelessWidget {
  const _LinkTile({
    super.key,
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.uri,
  });
  final String title, subtitle;
  final IconData icon;
  final Uri uri;

  Future<void> open(BuildContext context) async {
    final messenger = ScaffoldMessenger.maybeOf(context);
    var opened = false;
    try {
      opened = await openExternal(uri);
    } catch (_) {}
    if (!opened) {
      messenger?.showSnackBar(
        SnackBar(
          content: Text(
            uri.scheme == 'mailto'
                ? 'Não foi possível abrir o email. Escreva para ${uri.path}.'
                : 'Não foi possível abrir. Acesse ${uri.host}.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => StudyTile(
    title: title,
    subtitle: subtitle,
    icon: icon,
    trailing: Icon(
      symbol(context, CupertinoIcons.arrow_up_right, Icons.open_in_new),
      size: 18,
      color: Theme.of(context).colorScheme.onSurfaceVariant,
    ),
    onTap: () => open(context),
  );
}

/// Empty state of a Conta section, as a card instead of loose text.
class _EmptyCard extends StatelessWidget {
  const _EmptyCard(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => StudyPanel(
    child: Text(
      text,
      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
        color: Theme.of(context).colorScheme.onSurfaceVariant,
      ),
    ),
  );
}

/// Expandable explanation in the same card shape as [StudyTile].
class _CardExpansion extends StatelessWidget {
  const _CardExpansion({
    required this.title,
    required this.icon,
    required this.text,
  });
  final String title, text;
  final IconData icon;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final shape = RoundedSuperellipseBorder(
      borderRadius: BorderRadius.circular(16),
      side: BorderSide(color: theme.colorScheme.outlineVariant),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: theme.colorScheme.surface,
        shape: shape,
        clipBehavior: Clip.antiAlias,
        child: ExpansionTile(
          shape: const Border(),
          collapsedShape: const Border(),
          tilePadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
          childrenPadding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
          leading: Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: theme.colorScheme.surfaceContainerLow,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(
              icon,
              size: 21,
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          title: Text(title, style: theme.textTheme.titleMedium),
          children: [
            Text(
              text,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Metrics-only problem in the sync card: answers are fine, so it is a
/// quiet notice with the way out, not an error.
class _MetricsNotice extends StatelessWidget {
  const _MetricsNotice({required this.text, required this.onManage});
  final String text;
  final VoidCallback onManage;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final p = StudyPalette.of(context);
    return DecoratedBox(
      decoration: ShapeDecoration(
        color: p.brandSoft,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 8, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                Icon(
                  symbol(context, CupertinoIcons.info, Icons.info_outline),
                  size: 20,
                  color: p.brandInk,
                ),
                Expanded(
                  child: Text(
                    text,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSurface,
                    ),
                  ),
                ),
              ],
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                key: const Key('manage-devices'),
                onPressed: onManage,
                child: const Text('Gerenciar aparelhos'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Sign-out, set apart from navigation rows and drawn in the error color.
class _LogoutRow extends StatefulWidget {
  const _LogoutRow({required this.onTap});
  final Future<void> Function() onTap;
  @override
  State<_LogoutRow> createState() => _LogoutRowState();
}

class _LogoutRowState extends State<_LogoutRow> {
  bool busy = false;
  Future<void> run() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await widget.onTap();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          const SnackBar(
            content: Text('Não foi possível sair agora. Tente novamente.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = theme.colorScheme.error;
    return Semantics(
      button: true,
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: theme.colorScheme.outlineVariant),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: const Key('logout'),
          onTap: busy ? null : run,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
              child: Row(
                spacing: 14,
                children: [
                  // Arrow leaving the box (SF rectangle.portrait.and.arrow.right).
                  Icon(Icons.logout_rounded, size: 21, color: color),
                  Flexible(
                    child: Text(
                      busy ? 'Saindo…' : 'Sair da conta',
                      style: theme.textTheme.titleMedium?.copyWith(
                        color: color,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key, required this.c, required this.subject});
  final StudyController c;
  final String subject;
  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  late Future<Json> future;
  final older = <Json>[];
  String? nextCursor;
  bool loadingMore = false, requestedMore = false;
  String? pageError;

  Future<void> more(String cursor) async {
    if (loadingMore) return;
    final epoch = widget.c.epoch;
    final firstPage = future;
    bool current() =>
        mounted && epoch == widget.c.epoch && identical(future, firstPage);
    setState(() {
      loadingMore = true;
      pageError = null;
    });
    try {
      final page = await widget.c.historyPage(widget.subject, before: cursor);
      if (!current()) return;
      setState(() {
        older.addAll((page['items'] as List? ?? const []).cast<Json>());
        requestedMore = true;
        nextCursor = page['next_before'] as String?;
      });
    } catch (e) {
      if (current()) {
        setState(() => pageError = friendlyError(e));
      }
    } finally {
      if (current()) setState(() => loadingMore = false);
    }
  }

  @override
  void initState() {
    super.initState();
    future = widget.c.historyPage(widget.subject);
    unawaited(widget.c.entered('history'));
  }

  @override
  Widget build(BuildContext context) => LoadView(
    title: 'Histórico',
    compact: false,
    future: future,
    retry: () => setState(() {
      older.clear();
      requestedMore = false;
      loadingMore = false;
      nextCursor = null;
      pageError = null;
      future = widget.c.historyPage(widget.subject, refresh: true);
    }),
    builder: (data) => StudyPage(
      title: 'Histórico',
      children: [
        for (final attempt in [
          ...(data['attempts'] ?? data['items'] ?? []) as List,
          ...older,
        ])
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 8,
                  children: [
                    Text(
                      attempt['correct'] == true
                          ? 'Resposta correta'
                          : 'Resposta incorreta',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    if (attempt['preview'] is String)
                      Text(
                        attempt['preview'],
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                      )
                    else if (attempt['stem'] != null)
                      RichStudyText(attempt['stem'], section: 'history'),
                    AnswerExplanationButton(
                      buttonKey: Key(
                        'history-explanation-${attempt['slot_id']}',
                      ),
                      load: attempt.containsKey('preview')
                          ? () async {
                              final detail = await widget.c.historyDetail(
                                widget.subject,
                                attempt['slot_id'],
                              );
                              return AnswerExplanationData(
                                question: detail['question'],
                                acknowledgment: detail,
                                selectedAnswer: detail['answer'],
                                section: 'history',
                              );
                            }
                          : null,
                      data: AnswerExplanationData(
                        question: attempt['question'] is Map
                            ? Map<String, dynamic>.from(
                                attempt['question'] as Map,
                              )
                            : {'stem': attempt['stem'] ?? ''},
                        acknowledgment: Map<String, dynamic>.from(
                          attempt as Map,
                        ),
                        selectedAnswer: attempt['answer'],
                        section: 'history',
                      ),
                    ),
                    Text(
                      attempt['accepted_at'] ?? '',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ),
          ),
        if (pageError != null) Notice(pageError!, error: true),
        if ((requestedMore ? nextCursor : data['next_before'] as String?)
            case final String cursor)
          TextButton(
            onPressed: loadingMore ? null : () => more(cursor),
            child: Text(
              loadingMore ? 'Carregando…' : 'Mostrar mais tentativas',
            ),
          ),
        if (((data['attempts'] ?? data['items'] ?? []) as List).isEmpty)
          StudyEmptyState(
            title: 'Seu histórico começa na prática',
            description:
                'Responda às questões de um conteúdo para acompanhar suas tentativas aqui.',
            icon: symbol(context, CupertinoIcons.clock, Icons.history),
          ),
      ],
    ),
  );
}
