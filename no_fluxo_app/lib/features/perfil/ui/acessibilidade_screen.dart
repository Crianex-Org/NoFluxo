import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/acessibilidade.dart';
import '../../../core/theme/app_colors.dart';

/// Perfil › Acessibilidade: as cinco opções do menu de acessibilidade do
/// site. Valem na hora para o app inteiro e ficam salvas no aparelho.
class AcessibilidadeScreen extends ConsumerWidget {
  const AcessibilidadeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ligadas = ref.watch(acessibilidadeProvider);
    final tema = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Acessibilidade')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            'As mesmas opções do menu de acessibilidade do site. Valem na '
            'hora e ficam salvas neste aparelho.',
            style: tema.bodySmall,
          ),
          const SizedBox(height: 16),
          Card(
            child: Column(
              children: [
                for (final opcao in OpcaoAcessibilidade.values)
                  SwitchListTile(
                    secondary: Icon(opcao.icone, color: AppColors.accent),
                    title: Text(opcao.titulo),
                    subtitle: Text(opcao.descricao),
                    value: ligadas.contains(opcao),
                    onChanged: (v) => ref
                        .read(acessibilidadeProvider.notifier)
                        .definir(opcao, v),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
