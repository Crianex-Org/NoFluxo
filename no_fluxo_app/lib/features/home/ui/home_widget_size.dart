import 'package:flutter/material.dart';

import '../domain/home_state.dart';

Future<HomeCardSize?> pickHomeWidgetSize(
  BuildContext context, {
  required String title,
  required IconData icon,
  required HomeCardSize selected,
  bool adding = false,
}) => showModalBottomSheet<HomeCardSize>(
  context: context,
  useRootNavigator: true,
  useSafeArea: true,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (context) {
    final theme = Theme.of(context);
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          spacing: 12,
          children: [
            Text(
              adding ? 'Adicionar widget' : 'Tamanho do widget',
              style: theme.textTheme.headlineSmall,
            ),
            Text(title, style: theme.textTheme.bodyLarge),
            for (final size in HomeCardSize.values)
              Card(
                margin: EdgeInsets.zero,
                color: size == selected
                    ? theme.colorScheme.primaryContainer
                    : theme.colorScheme.surfaceContainer,
                child: ListTile(
                  shape: const RoundedRectangleBorder(
                    borderRadius: BorderRadius.all(Radius.circular(16)),
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 6,
                  ),
                  leading: HomeWidgetShape(size: size, icon: icon),
                  title: Text(size.label),
                  subtitle: Text(switch (size) {
                    HomeCardSize.small => 'Meia largura · 1 item',
                    HomeCardSize.medium => 'Largura inteira · até 2 itens',
                    HomeCardSize.large => 'Largura inteira · até 4 itens',
                  }),
                  selected: size == selected,
                  trailing: size == selected
                      ? const Icon(Icons.check_circle_outline)
                      : const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).pop(size),
                ),
              ),
          ],
        ),
      ),
    );
  },
);

class HomeWidgetShape extends StatelessWidget {
  const HomeWidgetShape({super.key, required this.size, required this.icon});

  final HomeCardSize size;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return ExcludeSemantics(
      child: SizedBox(
        width: 46,
        height: 44,
        child: Align(
          alignment: Alignment.centerLeft,
          child: Container(
            width: size == HomeCardSize.small ? 23 : 46,
            height: size == HomeCardSize.large ? 44 : 22,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: const BorderRadius.all(Radius.circular(6)),
              border: Border.all(color: colors.outlineVariant),
            ),
            child: Icon(icon, size: 13, color: colors.primary),
          ),
        ),
      ),
    );
  }
}
