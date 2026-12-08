import 'package:flutter_mobile/core/theme/lumi_chart.dart';
import 'package:flutter_test/flutter_test.dart';

List<int> _labels(int first, int last) => [
      for (var y = first; y <= last; y++)
        if (LumiChart.labelsYear(y.toDouble(), first, last)) y,
    ];

void main() {
  test('a year axis ends on the last year and never crowds its labels', () {
    expect(_labels(2024, 2026), [2024, 2025, 2026]);
    expect(_labels(2011, 2026), [2011, 2014, 2017, 2020, 2023, 2026]);
    expect(_labels(2012, 2025), [2013, 2016, 2019, 2022, 2025]);
    expect(_labels(1950, 2026).length, lessThanOrEqualTo(7));
    expect(LumiChart.labelsYear(2020.5, 2011, 2026), isFalse);
  });
}
