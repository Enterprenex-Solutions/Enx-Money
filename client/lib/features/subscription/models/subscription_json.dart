// Parse numeric values returned by JSON and MySQL DECIMAL columns.
double? subscriptionDecimal(Object? value) {
  if (value == null) return null;

  final result = value is num
      ? value.toDouble()
      : double.tryParse(value.toString());

  if (result == null || !result.isFinite) {
    throw const FormatException('Invalid subscription amount');
  }

  return result;
}

int? subscriptionInteger(Object? value) {
  if (value == null) return null;

  final result = subscriptionDecimal(value)!;

  if (result != result.truncateToDouble()) {
    throw const FormatException('Invalid integer value');
  }

  return result.toInt();
}
