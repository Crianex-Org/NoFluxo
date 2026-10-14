import 'package:go_router/go_router.dart';

import 'ui/grade_screen.dart';

/// Rotas da aba Planejar (plano de formatura + grade horária semanal).
final List<RouteBase> gradeRoutes = [
  GoRoute(
    path: '/grade',
    name: 'grade',
    builder: (context, state) => const GradeScreen(),
  ),
];
