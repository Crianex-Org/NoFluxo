import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/home_controller.dart';
import '../data/home_notification_scheduler.dart';
import '../domain/home_reminders.dart';
import '../domain/home_state.dart';
import 'home_screen.dart';
import 'home_widget_size.dart';

class HomeEditor extends ConsumerWidget {
  const HomeEditor({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scope = ref.watch(homeScopeProvider);
    final controller = scope == null
        ? null
        : ref.watch(homeControllerProvider(scope));
    final cards = controller?.record?.visible.cards ?? const <HomeCard>[];
    final available = HomeCardKind.values.where(
      (kind) => kind.available && !cards.any((card) => card.kind == kind.name),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Editar início')),
      body: ReorderableListView.builder(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 28),
        buildDefaultDragHandles: false,
        itemCount: cards.length,
        onReorder: (from, to) async {
          final card = cards[from];
          final sequence = [...cards]..removeAt(from);
          final destination = from < to ? to - 1 : to;
          await saveHomeEdit(
            context,
            controller!,
            HomeEdit(
              'move',
              card.id,
              null,
              destination < sequence.length ? sequence[destination].id : null,
            ),
          );
        },
        itemBuilder: (context, index) {
          final card = cards[index];
          final kind = HomeCardKind.of(card);
          final label = kind?.label ?? 'Cartão indisponível';
          return Card(
            key: ValueKey(card.id),
            margin: const EdgeInsets.only(bottom: 8),
            clipBehavior: Clip.antiAlias,
            child: ListTile(
              contentPadding: const EdgeInsetsDirectional.only(
                start: 12,
                end: 2,
              ),
              leading: HomeWidgetShape(
                size: card.size,
                icon: kind?.icon ?? Icons.widgets_outlined,
              ),
              title: Text(label),
              subtitle: Text(card.size.label),
              onTap: kind == null
                  ? null
                  : () => resizeHomeWidget(context, controller!, card, kind),
              onLongPress: kind == null
                  ? null
                  : () => resizeHomeWidget(context, controller!, card, kind),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (kind != null)
                    IconButton(
                      tooltip: 'Lembretes de $label',
                      onPressed: () => showModalBottomSheet<void>(
                        context: context,
                        useSafeArea: true,
                        isScrollControlled: true,
                        useRootNavigator: true,
                        showDragHandle: true,
                        builder: (_) => _ReminderEditor(
                          scope: scope!,
                          card: card,
                          kind: kind,
                        ),
                      ),
                      icon: const Icon(Icons.notifications_outlined),
                    ),
                  IconButton(
                    tooltip: 'Remover $label',
                    onPressed: () => saveHomeEdit(
                      context,
                      controller!,
                      HomeEdit('remove', card.id, card.toJson(), null),
                    ),
                    icon: const Icon(Icons.remove_circle_outline),
                  ),
                  ReorderableDragStartListener(
                    index: index,
                    child: Semantics(
                      label: 'Mover $label',
                      child: const SizedBox(
                        width: 48,
                        height: 48,
                        child: Icon(Icons.drag_handle),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
        header: const Padding(
          padding: EdgeInsets.fromLTRB(12, 8, 12, 12),
          child: Text(
            'Segure um widget para mudar seu tamanho. Arraste para reordenar.',
          ),
        ),
        footer: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (available.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 18, 16, 4),
                child: Text(
                  'Adicionar widgets',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
            for (final kind in available)
              ListTile(
                leading: Icon(kind.icon),
                title: Text(kind.label),
                trailing: const Icon(Icons.add),
                enabled: controller?.record != null,
                onTap: controller?.record == null
                    ? null
                    : () async {
                        final initial = HomeCard(id: homeId(), kind: kind.name);
                        final size = await pickHomeWidgetSize(
                          context,
                          title: kind.label,
                          icon: kind.icon,
                          selected: initial.size,
                          adding: true,
                        );
                        if (!context.mounted || size == null) return;
                        final card = HomeCard(
                          id: initial.id,
                          kind: initial.kind,
                          settings: {'size': size.name},
                        );
                        await saveHomeEdit(
                          context,
                          controller!,
                          HomeEdit('add', card.id, null, card.toJson()),
                        );
                      },
              ),
          ],
        ),
      ),
    );
  }
}

Future<void> resizeHomeWidget(
  BuildContext context,
  HomeController controller,
  HomeCard card,
  HomeCardKind kind,
) async {
  final size = await pickHomeWidgetSize(
    context,
    title: kind.label,
    icon: kind.icon,
    selected: card.size,
  );
  if (!context.mounted || size == null || size == card.size) return;
  await saveHomeEdit(
    context,
    controller,
    HomeEdit('size', card.id, card.settings['size'], size.name),
  );
}

Future<void> saveHomeEdit(
  BuildContext context,
  HomeController controller,
  HomeEdit edit,
) async {
  try {
    await controller.edit(edit);
  } catch (_) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Não foi possível salvar neste aparelho.'),
        ),
      );
    }
  }
}

class _ReminderEditor extends ConsumerStatefulWidget {
  const _ReminderEditor({
    required this.scope,
    required this.card,
    required this.kind,
  });
  final HomeScope scope;
  final HomeCard card;
  final HomeCardKind kind;

  @override
  ConsumerState<_ReminderEditor> createState() => _ReminderEditorState();
}

class _ReminderEditorState extends ConsumerState<_ReminderEditor> {
  late CardReminder _rule = CardReminder.fromJson(
    widget.card.settings['reminder'],
  );
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final device = ref.watch(homeDeviceRemindersProvider(widget.scope));
    final time = TimeOfDay(hour: _rule.hour, minute: _rule.minute);
    final active = device.enabled?.contains(widget.card.id) ?? false;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Text(
              widget.kind.label,
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            SwitchListTile.adaptive(
              contentPadding: EdgeInsets.zero,
              title: const Text('Notificar neste aparelho'),
              value: active,
              onChanged: device.enabled == null || _busy
                  ? null
                  : (enabled) => _enable(device, enabled),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Horário do lembrete'),
              trailing: Text(time.format(context)),
              onTap: () async {
                final updated = await showTimePicker(
                  context: context,
                  initialTime: time,
                );
                if (updated == null || !mounted) return;
                setState(
                  () => _rule = CardReminder(
                    hour: updated.hour,
                    minute: updated.minute,
                    days: _rule.days,
                    offsetMinutes: _rule.offsetMinutes,
                  ),
                );
              },
            ),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                for (final (day, label) in const [
                  'Seg',
                  'Ter',
                  'Qua',
                  'Qui',
                  'Sex',
                  'Sáb',
                  'Dom',
                ].indexed)
                  FilterChip(
                    label: Text(label),
                    selected: _rule.days.contains(day + 1),
                    onSelected: (selected) {
                      final days = {..._rule.days};
                      selected ? days.add(day + 1) : days.remove(day + 1);
                      setState(
                        () => _rule = CardReminder(
                          hour: _rule.hour,
                          minute: _rule.minute,
                          days: days.toList()..sort(),
                          offsetMinutes: _rule.offsetMinutes,
                        ),
                      );
                    },
                  ),
              ],
            ),
            if (widget.kind == HomeCardKind.deadlines)
              DropdownButtonFormField<int>(
                initialValue: _rule.offsetMinutes ?? 0,
                decoration: const InputDecoration(labelText: 'Antes do prazo'),
                items: const [
                  DropdownMenuItem(value: 0, child: Text('Desativado')),
                  DropdownMenuItem(value: 60, child: Text('1 hora antes')),
                  DropdownMenuItem(value: 180, child: Text('3 horas antes')),
                  DropdownMenuItem(value: 1440, child: Text('1 dia antes')),
                ],
                onChanged: (value) => setState(
                  () => _rule = CardReminder(
                    hour: _rule.hour,
                    minute: _rule.minute,
                    days: _rule.days,
                    offsetMinutes: value == 0 ? null : value,
                  ),
                ),
              ),
            if (widget.kind == HomeCardKind.classes)
              const ClassReminderControl(),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _busy ? null : _save,
                child: const Text('Salvar horário'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _enable(HomeDeviceReminders device, bool enabled) async {
    setState(() => _busy = true);
    await changeDeviceReminder(context, device, widget.card.id, enabled);
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      final control = ref.read(homeControllerProvider(widget.scope));
      final current = control.record?.visible.cards
          .where((card) => card.id == widget.card.id)
          .firstOrNull;
      if (current == null) return;
      await control.edit(
        HomeEdit(
          'reminder',
          current.id,
          widget.card.settings['reminder'],
          _rule.toJson(),
        ),
      );
      if (mounted) Navigator.of(context).pop();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível salvar o horário.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }
}

Future<void> changeDeviceReminder(
  BuildContext context,
  HomeDeviceReminders device,
  String target,
  bool enabled,
) async {
  try {
    if (await device.setEnabled(target, enabled)) return;
  } catch (_) {
    // Report plugin and persistence errors through the same visible feedback.
  }
  if (context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Não foi possível alterar o lembrete. Confira as permissões do aparelho.',
        ),
      ),
    );
  }
}

class ClassReminderControl extends ConsumerWidget {
  const ClassReminderControl({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scope = ref.watch(homeScopeProvider);
    final controller = scope == null
        ? null
        : ref.watch(homeControllerProvider(scope));
    final device = scope == null
        ? null
        : ref.watch(homeDeviceRemindersProvider(scope));
    final rule =
        controller?.record?.visible.classRule ?? const <String, dynamic>{};
    final lead = const [10, 30, 60].contains(rule['lead'])
        ? rule['lead'] as int
        : device?.previousClassLead ?? 30;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          title: const Text('Avisar antes da aula'),
          value: device?.enabled?.contains('class-rule') ?? false,
          onChanged: device?.enabled == null
              ? null
              : (enabled) async {
                  if (enabled &&
                      controller != null &&
                      rule.isEmpty &&
                      device?.previousClassLead != null) {
                    await saveHomeEdit(
                      context,
                      controller,
                      HomeEdit('class_rule', 'class-rule', rule, {
                        'lead': lead,
                      }),
                    );
                  }
                  if (context.mounted) {
                    await changeDeviceReminder(
                      context,
                      device!,
                      'class-rule',
                      enabled,
                    );
                  }
                },
        ),
        Wrap(
          spacing: 8,
          children: [
            for (final minutes in const [10, 30, 60])
              ChoiceChip(
                label: Text('$minutes min'),
                selected: minutes == lead,
                onSelected: controller?.record == null
                    ? null
                    : (selected) {
                        if (selected) {
                          saveHomeEdit(
                            context,
                            controller!,
                            HomeEdit('class_rule', 'class-rule', rule, {
                              ...rule,
                              'lead': minutes,
                            }),
                          );
                        }
                      },
              ),
          ],
        ),
      ],
    );
  }
}
