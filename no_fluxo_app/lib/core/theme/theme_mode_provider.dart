import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// O tema salvo prevalece. O padrão histórico do planejador é o tema escuro.
const _kChaveTema = 'tema_app';

ThemeMode _deTexto(String? valor) => switch (valor) {
  'claro' => ThemeMode.light,
  'sistema' => ThemeMode.system,
  _ => ThemeMode.dark,
};

String _paraTexto(ThemeMode modo) => switch (modo) {
  ThemeMode.light => 'claro',
  ThemeMode.dark => 'escuro',
  ThemeMode.system => 'sistema',
};

/// Lê o modo salvo ANTES do runApp, para o primeiro frame já sair no tema
/// certo (sem flash de tema errado durante um load assíncrono).
Future<ThemeMode> carregarThemeModeSalvo() async {
  final prefs = await SharedPreferences.getInstance();
  return _deTexto(prefs.getString(_kChaveTema));
}

class ThemeModeNotifier extends Notifier<ThemeMode> {
  ThemeModeNotifier([this._inicial = ThemeMode.dark]);

  final ThemeMode _inicial;

  @override
  ThemeMode build() => _inicial;

  Future<void> definir(ThemeMode modo) async {
    if (modo == state) return;
    state = modo;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kChaveTema, _paraTexto(modo));
  }
}

/// Modo de tema atual, consumido pelo MaterialApp (main.dart) e pelo seletor
/// no Perfil. Em main.dart é sobrescrito com o valor salvo no boot.
final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>(
  ThemeModeNotifier.new,
);
