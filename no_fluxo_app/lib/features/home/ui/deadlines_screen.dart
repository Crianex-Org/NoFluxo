import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/home_controller.dart';
import '../domain/home_state.dart';
import 'home_editor.dart';
import 'home_screen.dart';

class DeadlinesScreen extends ConsumerStatefulWidget {
  const DeadlinesScreen({super.key, this.addOnOpen = false});
  final bool addOnOpen;

  @override
  ConsumerState<DeadlinesScreen> createState() => _DeadlinesScreenState();
}

class _DeadlinesScreenState extends ConsumerState<DeadlinesScreen> {
  bool _prompted = false;

  @override
  Widget build(BuildContext context) {
    final scope = ref.watch(homeScopeProvider);
    final controller = scope == null
        ? null
        : ref.watch(homeControllerProvider(scope));
    final snapshot = controller?.record?.visible;
    final deadlines = [...?snapshot?.deadlines]
      ..sort((a, b) {
        if (a.completed != b.completed) return a.completed ? 1 : -1;
        return a.date.compareTo(b.date);
      });
    if (widget.addOnOpen && !_prompted && snapshot != null) {
      _prompted = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _edit(controller!);
      });
    }
    return Scaffold(
      appBar: AppBar(
        title: const Text('Prazos'),
        actions: [
          IconButton(
            tooltip: 'Adicionar prazo',
            onPressed: snapshot == null ? null : () => _edit(controller!),
            icon: const Icon(Icons.add),
          ),
        ],
      ),
      body: snapshot == null
          ? Center(
              child: controller?.localError == true
                  ? TextButton(
                      onPressed: controller!.retry,
                      child: const Text('Tentar novamente'),
                    )
                  : const CircularProgressIndicator(),
            )
          : deadlines.isEmpty
          ? Center(
              child: TextButton.icon(
                onPressed: () => _edit(controller!),
                icon: const Icon(Icons.add),
                label: const Text('Adicionar primeiro prazo'),
              ),
            )
          : ListView.builder(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 20),
              itemCount: deadlines.length,
              itemBuilder: (context, index) {
                final deadline = deadlines[index];
                final time = deadline.time?.toLocal();
                return ListTile(
                  key: ValueKey(deadline.id),
                  leading: Checkbox(
                    value: deadline.completed,
                    semanticLabel: 'Concluir ${deadline.title}',
                    onChanged: (value) => saveHomeEdit(
                      context,
                      controller!,
                      HomeEdit('deadline_patch', deadline.id, deadline.fields, {
                        'completed': value ?? false,
                      }),
                    ),
                  ),
                  title: Text(deadline.title),
                  subtitle: Text(
                    [
                      homeShortDate(deadline.date),
                      if (time != null)
                        TimeOfDay.fromDateTime(time).format(context),
                      ?deadline.course,
                    ].join(' · '),
                  ),
                  onTap: () => _edit(controller!, deadline),
                  trailing: PopupMenuButton<String>(
                    onSelected: (action) {
                      if (action == 'edit') {
                        _edit(controller!, deadline);
                      } else {
                        _delete(controller!, deadline);
                      }
                    },
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 'edit', child: Text('Editar')),
                      PopupMenuItem(value: 'delete', child: Text('Excluir')),
                    ],
                  ),
                );
              },
            ),
    );
  }

  Future<void> _edit(
    HomeController controller, [
    HomeDeadline? deadline,
  ]) async {
    final fields = await showModalBottomSheet<Json>(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => _DeadlineForm(deadline: deadline),
    );
    if (fields == null || !mounted) return;
    if (deadline == null) {
      await saveHomeEdit(
        context,
        controller,
        HomeEdit('deadline_create', homeId(), null, fields),
      );
    } else {
      final changes = Json.fromEntries(
        fields.entries.where(
          (entry) => entry.value != deadline.fields[entry.key],
        ),
      );
      if (changes.isNotEmpty) {
        await saveHomeEdit(
          context,
          controller,
          HomeEdit('deadline_patch', deadline.id, deadline.fields, changes),
        );
      }
    }
  }

  Future<void> _delete(HomeController controller, HomeDeadline deadline) async {
    final approved = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Excluir prazo?'),
        content: Text(deadline.title),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Excluir'),
          ),
        ],
      ),
    );
    if (approved == true && mounted) {
      await saveHomeEdit(
        context,
        controller,
        HomeEdit('deadline_delete', deadline.id, deadline.fields, null),
      );
    }
  }
}

class _DeadlineForm extends StatefulWidget {
  const _DeadlineForm({this.deadline});
  final HomeDeadline? deadline;

  @override
  State<_DeadlineForm> createState() => _DeadlineFormState();
}

class _DeadlineFormState extends State<_DeadlineForm> {
  final _form = GlobalKey<FormState>();
  late final _title = TextEditingController(text: widget.deadline?.title);
  late final _course = TextEditingController(text: widget.deadline?.course);
  late DateTime _date =
      widget.deadline?.date ?? DateUtils.dateOnly(DateTime.now());
  late TimeOfDay? _time = widget.deadline?.time == null
      ? null
      : TimeOfDay.fromDateTime(widget.deadline!.time!.toLocal());

  @override
  void dispose() {
    _title.dispose();
    _course.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        20,
        0,
        20,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 12,
          children: [
            Text(
              widget.deadline == null ? 'Novo prazo' : 'Editar prazo',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            TextFormField(
              controller: _title,
              maxLength: 160,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Título',
                counterText: '',
              ),
              validator: (text) =>
                  (text?.trim().isEmpty ?? true) ? 'Informe um título.' : null,
            ),
            TextFormField(
              controller: _course,
              maxLength: 100,
              decoration: const InputDecoration(
                labelText: 'Disciplina (opcional)',
                counterText: '',
              ),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Data'),
              trailing: Text('${homeShortDate(_date)}/${_date.year}'),
              onTap: () async {
                final date = await showDatePicker(
                  context: context,
                  initialDate: _date,
                  firstDate: DateTime(2000),
                  lastDate: DateTime(2100, 12, 31),
                  helpText: 'Escolher data',
                  cancelText: 'Cancelar',
                  confirmText: 'Confirmar',
                );
                if (date != null && mounted) setState(() => _date = date);
              },
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Hora (opcional)'),
              subtitle: Text(_time?.format(context) ?? 'Sem horário'),
              trailing: _time == null
                  ? null
                  : IconButton(
                      tooltip: 'Remover horário',
                      onPressed: () => setState(() => _time = null),
                      icon: const Icon(Icons.close),
                    ),
              onTap: () async {
                final time = await showTimePicker(
                  context: context,
                  initialTime: _time ?? const TimeOfDay(hour: 18, minute: 0),
                );
                if (time != null && mounted) setState(() => _time = time);
              },
            ),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _save,
                child: const Text('Salvar prazo'),
              ),
            ),
          ],
        ),
      ),
    ),
  );

  void _save() {
    if (!_form.currentState!.validate()) return;
    final time = _time;
    final original = widget.deadline?.time;
    final oldWall = original == null
        ? null
        : TimeOfDay.fromDateTime(original.toLocal());
    final sameDate = DateUtils.isSameDay(_date, widget.deadline?.date);
    final due = time == oldWall && sameDate
        ? original
        : time == null
        ? null
        : DateTime(_date.year, _date.month, _date.day, time.hour, time.minute);
    Navigator.pop(context, <String, dynamic>{
      'title': _title.text.trim(),
      'course': _course.text.trim().isEmpty ? null : _course.text.trim(),
      'due_date': _date.toIso8601String().split('T').first,
      'due_at': due?.toUtc().toIso8601String(),
      'completed': widget.deadline?.completed ?? false,
    });
  }
}
