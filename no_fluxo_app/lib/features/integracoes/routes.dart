import 'package:go_router/go_router.dart';

import 'portal_config.dart';
import 'ui/integracoes_screen.dart';

export 'portal_config.dart';

final List<RouteBase> portalIntegrationRoutes = [
  if (portalIntegrationsEnabled)
    GoRoute(
      path: portalIntegrationsPath,
      builder: (_, _) => const IntegracoesScreen(),
    ),
  if (portalIntegrationsEnabled)
    GoRoute(
      path: portalOnboardingPath,
      builder: (_, _) => const IntegracoesScreen(firstRun: true),
    ),
];
