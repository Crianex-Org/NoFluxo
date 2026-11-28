import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

enum AcademicPortal {
  sigaa('SIGAA', 'Usuário ou matrícula', 'autenticacao.unb.br'),
  aprender3('Aprender3', 'CPF (só números)', 'aprender3.unb.br');

  const AcademicPortal(this.label, this.usernameLabel, this.signInHost);

  final String label;
  final String usernameLabel;
  final String signInHost;
}

class PortalCredentials {
  const PortalCredentials({required this.username, required this.password});

  final String username;
  final String password;
}

final portalVaultProvider = Provider<PortalVault>((_) => const PortalVault());

/// One protected local slot for each NoFluxo profile and university portal.
class PortalVault {
  const PortalVault();

  static const _channel = MethodChannel('br.unb.nofluxo/portal_integrations');

  String _id(String scope, AcademicPortal portal) =>
      sha256.convert(utf8.encode('$scope\n${portal.name}')).toString();

  Future<bool> has(String scope, AcademicPortal portal) async =>
      await _channel.invokeMethod<bool>('has', {'id': _id(scope, portal)}) ??
      false;

  Future<PortalCredentials?> read(String scope, AcademicPortal portal) async {
    final data = await _channel.invokeMapMethod<String, String>('read', {
      'id': _id(scope, portal),
    });
    if (data == null) return null;
    return PortalCredentials(
      username: data['username']!,
      password: data['password']!,
    );
  }

  Future<void> save(
    String scope,
    AcademicPortal portal,
    PortalCredentials credentials,
  ) => _channel.invokeMethod<void>('save', {
    'id': _id(scope, portal),
    'username': credentials.username,
    'password': credentials.password,
  });

  Future<void> remove(String scope, AcademicPortal portal) =>
      _channel.invokeMethod<void>('remove', {'id': _id(scope, portal)});

  String _snapshotId(String scope, AcademicPortal portal) =>
      _id('snapshot-v1\n$scope', portal);

  Future<String?> readSnapshot(String scope, AcademicPortal portal) => _channel
      .invokeMethod<String>('readSnapshot', {'id': _snapshotId(scope, portal)});

  Future<void> writeSnapshot(
    String scope,
    AcademicPortal portal,
    String payload,
  ) => _channel.invokeMethod<void>('writeSnapshot', {
    'id': _snapshotId(scope, portal),
    'payload': payload,
  });

  Future<void> removeSnapshot(String scope, AcademicPortal portal) => _channel
      .invokeMethod<void>('removeSnapshot', {'id': _snapshotId(scope, portal)});

  Future<String?> claimRefresh(String scope, AcademicPortal portal) =>
      _channel.invokeMethod<String>('claimRefresh', {'id': _id(scope, portal)});

  Future<void> releaseRefresh(String scope, AcademicPortal portal) =>
      _channel.invokeMethod<void>('releaseRefresh', {'id': _id(scope, portal)});

  Future<bool> replaceSnapshotIfCurrent(
    String scope,
    AcademicPortal portal,
    String claim,
    String payload,
  ) async =>
      await _channel.invokeMethod<bool>('writeSnapshotIfCurrent', {
        'id': _snapshotId(scope, portal),
        'credential': _id(scope, portal),
        'claim': claim,
        'payload': payload,
      }) ??
      false;

  Future<int?> beginTest() => _channel.invokeMethod<int>('beginTest');

  Future<void> endTest(int? token) async {
    if (token != null) {
      await _channel.invokeMethod<void>('endTest', {'id': token});
    }
  }
}
