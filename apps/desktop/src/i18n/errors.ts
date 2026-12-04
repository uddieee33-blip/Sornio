/**
 * Maps native error codes to localized message keys. The native Rust layer
 * remains the authority and returns English `StoreError` text; the renderer
 * shows a localized message per code. In English the original native text is
 * shown verbatim (so existing acceptance expectations are unchanged); in other
 * languages the mapped key is translated.
 */
import type { DesktopKey } from './state';

export const ERROR_MESSAGE_KEYS: Record<string, DesktopKey> = {
  locked: 'err.locked',
  incorrect_password: 'err.incorrect_password',
  rate_limited: 'err.rate_limited',
  invalid_product: 'err.invalid_product',
  duplicate_sku: 'err.duplicate_sku',
  stock_conflict: 'err.stock_conflict',
  operation_conflict: 'err.operation_conflict',
  checkout_active: 'err.checkout_active',
  forbidden: 'err.forbidden',
  workspace_mismatch: 'err.workspace_mismatch',
  invalid_payment: 'err.invalid_payment',
  payment_conflict: 'err.payment_conflict',
  day_closed: 'err.day_closed',
  invalid_invoice: 'err.invalid_invoice',
  customer_missing: 'err.customer_missing',
  credit_limit: 'err.credit_limit',
  credit_conflict: 'err.credit_conflict',
  overpayment: 'err.overpayment',
  invalid_credit: 'err.invalid_credit',
  credit_collected: 'err.credit_collected',
  already_configured: 'err.already_configured',
  not_configured: 'err.not_configured',
  invalid_identity: 'err.invalid_identity',
  account_exists: 'err.account_exists',
  invalid_password: 'err.invalid_password',
  duplicate_settlement: 'err.duplicate_settlement',
  complex_credit_return: 'err.complex_credit_return',
  invalid_backup: 'err.invalid_backup',
  backup_business_mismatch: 'err.backup_business_mismatch',
  backup_storage: 'err.backup_storage',
  invalid_recovery_password: 'err.invalid_recovery_password',
  recovery_confirmation: 'err.recovery_confirmation',
  recovery_changed: 'err.recovery_changed',
  workspace_error: 'err.workspace_error',
  unavailable: 'err.unavailable',
};
