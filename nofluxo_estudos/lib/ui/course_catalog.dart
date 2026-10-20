import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import '../data/course_groups.dart';
import 'common.dart';

/// Filter changes stay within Estudar; opening a course still pushes its path.
class CourseGroupPicker extends StatelessWidget {
  const CourseGroupPicker({
    super.key,
    required this.courses,
    required this.selected,
    required this.onSelected,
  });
  final List<Json> courses;
  final CourseGroup selected;
  final ValueChanged<CourseGroup> onSelected;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 24),
    child: Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final group in CourseGroup.available(courses, selected))
          ChoiceChip(
            key: Key('course-filter-${group.id}'),
            label: Text('${group.label} · ${group.courses(courses).length}'),
            selected: selected == group,
            showCheckmark: false,
            materialTapTargetSize: MaterialTapTargetSize.padded,
            onSelected: (_) {
              if (selected != group) onSelected(group);
            },
          ),
      ],
    ),
  );
}

/// Entries are direct children of the page's lazy sliver list, so a growing
/// catalog does not render every course in a single oversized column.
List<Widget> courseCatalogEntries({
  required BuildContext context,
  required List<Json> courses,
  required CourseGroup selected,
  required Future<void> Function(Json course) onOpen,
  required VoidCallback onShowAll,
}) {
  final groups = selected == CourseGroup.all
      ? CourseGroup.values.where(
          (g) => g != CourseGroup.all && g.courses(courses).isNotEmpty,
        )
      : [selected];
  if (courses.isEmpty && selected == CourseGroup.all) {
    return const [Notice('Nenhum percurso disponível por enquanto.')];
  }
  return [
    for (final group in groups) ...[
      _GroupHeading(group: group, count: group.courses(courses).length),
      for (final course in group.courses(courses))
        CourseCard(
          key: Key('subject-${course['id']}'),
          title: course['title'],
          kind: course['kind'],
          compact: true,
          onTap: () => onOpen(course),
        ),
      if (group.courses(courses).isEmpty)
        StudyPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 12,
            children: [
              Text(
                'Nenhum percurso de ${group.label.toLowerCase()} disponível por enquanto.',
                style: Theme.of(context).textTheme.bodyLarge,
              ),
              Text(
                'Quando houver conteúdo publicado nesta área, ele aparecerá aqui.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
              TextButton(
                key: const Key('course-show-all'),
                onPressed: onShowAll,
                child: const Text('Ver todos os percursos'),
              ),
            ],
          ),
        ),
    ],
  ];
}

class _GroupHeading extends StatelessWidget {
  const _GroupHeading({required this.group, required this.count});
  final CourseGroup group;
  final int count;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final s = theme.colorScheme;
    final icon = switch (group) {
      CourseGroup.university => symbol(
        context,
        CupertinoIcons.building_2_fill,
        Icons.school_outlined,
      ),
      CourseGroup.concursos => symbol(
        context,
        CupertinoIcons.briefcase,
        Icons.work_outline_rounded,
      ),
      _ => symbol(context, CupertinoIcons.book, Icons.menu_book_rounded),
    };
    return Semantics(
      header: true,
      child: Padding(
        padding: const EdgeInsets.only(top: 20, bottom: 16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: ShapeDecoration(
                color: s.primaryContainer,
                shape: RoundedSuperellipseBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: Icon(icon, color: s.primary, size: 24),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 4,
                children: [
                  Text(
                    group.label,
                    style: theme.textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    '${group.description} · $count ${count == 1 ? 'percurso' : 'percursos'}',
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: s.onSurfaceVariant,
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
