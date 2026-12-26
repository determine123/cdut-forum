/// 成理校内论坛 · 主题
///
/// 取自校园气质：砚湖青为主色（#0E6F6B），暖琥珀为强调（#C2590D），
/// 浅色瓷白 / 深色曜暗，Material 3 配色算法生成完整色阶。
library;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

abstract final class CdutColors {
  static const lake = Color(0xFF0E6F6B);
  static const amber = Color(0xFFC2590D);
  static const geoTerracotta = Color(0xFFB42318);
  static const pine = Color(0xFF1F6B4A);
}

ThemeData buildCdutTheme(Brightness brightness) {
  final scheme =
      ColorScheme.fromSeed(
        seedColor: CdutColors.lake,
        brightness: brightness,
      ).copyWith(
        secondary: brightness == Brightness.dark
            ? const Color(0xffffb780)
            : CdutColors.amber,
        tertiary: brightness == Brightness.dark
            ? const Color(0xff8adac0)
            : CdutColors.pine,
      );

  final isDark = brightness == Brightness.dark;
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    brightness: brightness,
    scaffoldBackgroundColor: isDark
        ? const Color(0xFF0F191A)
        : const Color(0xFFF6F8F8),
    visualDensity: VisualDensity.standard,
  );

  return base.copyWith(
    cardTheme: CardThemeData(
      elevation: 0,
      margin: EdgeInsets.zero,
      color: isDark ? const Color(0xFF182527) : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(
          color: isDark ? const Color(0x22FFFFFF) : const Color(0x14000000),
        ),
      ),
    ),
    chipTheme: base.chipTheme.copyWith(
      selectedColor: scheme.primaryContainer,
      backgroundColor: scheme.surface,
      labelStyle: TextStyle(fontSize: 13, color: scheme.onSurface),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
      side: BorderSide(
        color: isDark ? const Color(0x22FFFFFF) : const Color(0x14000000),
      ),
    ),
    appBarTheme: AppBarTheme(
      systemOverlayStyle: isDark
          ? SystemUiOverlayStyle.light
          : SystemUiOverlayStyle.dark,
      backgroundColor: isDark
          ? const Color(0xFF0F1418)
          : const Color(0xFFF6F8F8),
      foregroundColor: scheme.onSurface,
      elevation: 0,
      scrolledUnderElevation: 0.5,
      centerTitle: false,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: isDark ? const Color(0xFF11171C) : Colors.white,
      indicatorColor: scheme.primaryContainer,
      surfaceTintColor: Colors.transparent,
    ),
  );
}
