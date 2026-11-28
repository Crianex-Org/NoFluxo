import 'package:flutter/foundation.dart';

const portalIntegrationsEnabled = bool.fromEnvironment(
  'ENABLE_PORTAL_INTEGRATIONS',
  defaultValue: kDebugMode,
);

const portalSilentPushEnabled =
    portalIntegrationsEnabled &&
    bool.fromEnvironment('ENABLE_PORTAL_SILENT_PUSH');

const portalRefreshType = 'portal_refresh';

const portalIntegrationsPath = '/integracoes';
const portalOnboardingPath = '/configurar-portais';
