import 'dart:typed_data';
import 'dart:ui';

import 'package:flutter_mobile/core/theme/lumi_tints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:gal/gal.dart';
import 'package:qr_flutter/qr_flutter.dart';

/// Saves the QR code for a text to the photo library, where banking apps can
/// pick it. False when the user did not allow it (asked on Android 10 and
/// older only).
typedef QrImageSaver = Future<bool> Function(String data, String name);

final qrImageSaverProvider = Provider<QrImageSaver>((ref) => _save);

Future<bool> _save(String data, String name) async {
  if (!await Gal.requestPermission()) return false;
  await Gal.putImageBytes(await qrPng(data), name: name);
  return true;
}

/// The code on white with the quiet margin scanners need.
Future<Uint8List> qrPng(String data) async {
  const side = 1080.0;
  const margin = 100.0;
  final recorder = PictureRecorder();
  final canvas = Canvas(recorder)
    ..drawRect(
      const Rect.fromLTWH(0, 0, side, side),
      Paint()..color = qrPaperColor,
    )
    ..translate(margin, margin);
  QrPainter(
    data: data,
    version: QrVersions.auto,
    errorCorrectionLevel: QrErrorCorrectLevel.M,
    gapless: true,
  ).paint(canvas, const Size.square(side - 2 * margin));
  final picture = recorder.endRecording();
  final image = await picture.toImage(side.toInt(), side.toInt());
  try {
    final png = await image.toByteData(format: ImageByteFormat.png);
    return png!.buffer.asUint8List();
  } finally {
    image.dispose();
    picture.dispose();
  }
}
