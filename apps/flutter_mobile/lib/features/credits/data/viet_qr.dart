import 'package:flutter/foundation.dart';

/// Banks by NAPAS BIN, as a transfer form names them (api.vietqr.io/v2/banks).
/// A BIN missing here still pays by QR; only the typed-in details are hidden.
const _banks = {
  '970400': 'SaigonBank',
  '970403': 'Sacombank',
  '970405': 'Agribank',
  '970407': 'Techcombank',
  '970409': 'Bac A Bank',
  '970412': 'PVcomBank',
  '970415': 'VietinBank',
  '970416': 'ACB',
  '970418': 'BIDV',
  '970419': 'NCB',
  '970422': 'MB Bank',
  '970423': 'TPBank',
  '970425': 'ABBANK',
  '970426': 'MSB',
  '970427': 'VietABank',
  '970428': 'Nam A Bank',
  '970430': 'PGBank',
  '970431': 'Eximbank',
  '970432': 'VPBank',
  '970433': 'VietBank',
  '970436': 'Vietcombank',
  '970437': 'HDBank',
  '970438': 'BaoViet Bank',
  '970440': 'SeABank',
  '970441': 'VIB',
  '970443': 'SHB',
  '970448': 'OCB',
  '970449': 'LPBank',
  '970452': 'KienlongBank',
};

/// What a VietQR transfer code says (EMVCo tag-length-value text): where the
/// money goes, how much, and the transfer note that identifies the order.
@immutable
class VietQr {
  const VietQr._({
    required this.data,
    required this.bankBin,
    required this.accountNumber,
    required this.amountVnd,
    this.note,
  });

  /// Null unless [data] is a whole code (its checksum matches) with a bank
  /// account and an amount in VND.
  static VietQr? tryParse(String? data) {
    if (data == null || data.length < 8) return null;
    final body = data.substring(0, data.length - 4);
    if (!body.endsWith('6304') ||
        data.substring(data.length - 4).toUpperCase() != _crc(body)) {
      return null;
    }
    final root = _fields(data);
    final account = _fields(_fields(root?['38'])?['01']);
    final bin = account?['00'] ?? '';
    final number = account?['01'] ?? '';
    final amount = num.tryParse(root?['54'] ?? '');
    if (bin.isEmpty ||
        number.isEmpty ||
        root?['53'] != '704' ||
        amount == null ||
        amount <= 0 ||
        amount != amount.truncate()) {
      return null;
    }
    final note = _fields(root?['62'])?['08']?.trim();
    return VietQr._(
      data: data,
      bankBin: bin,
      accountNumber: number,
      amountVnd: amount.toInt(),
      note: note == null || note.isEmpty ? null : note,
    );
  }

  /// The text the QR code carries.
  final String data;
  final String bankBin;
  final String accountNumber;
  final int amountVnd;
  final String? note;

  String? get bankName => _banks[bankBin];

  /// Two-digit tag, two-digit length, value; null when it does not add up.
  static Map<String, String>? _fields(String? text) {
    if (text == null) return null;
    final fields = <String, String>{};
    var i = 0;
    while (i < text.length) {
      if (i + 4 > text.length) return null;
      final length = int.tryParse(text.substring(i + 2, i + 4));
      if (length == null || length < 0 || i + 4 + length > text.length) {
        return null;
      }
      fields[text.substring(i, i + 2)] = text.substring(i + 4, i + 4 + length);
      i += 4 + length;
    }
    return fields;
  }

  /// CRC-16/CCITT-FALSE, the EMVCo checksum.
  static String _crc(String text) {
    var crc = 0xFFFF;
    for (final unit in text.codeUnits) {
      crc ^= (unit & 0xFF) << 8;
      for (var bit = 0; bit < 8; bit++) {
        crc = (crc & 0x8000) != 0 ? (crc << 1) ^ 0x1021 : crc << 1;
        crc &= 0xFFFF;
      }
    }
    return crc.toRadixString(16).toUpperCase().padLeft(4, '0');
  }
}
