/**
 * FloorLogic site logic — pure functions ported from the live app (demo
 * `main`, the October 2026 build). No DOM, no network, no clock except
 * `todayISO()`.
 */
export * from './money';
export * from './dates';
export * from './document-dates';
export * from './cartons';
export * from './roll';
export * from './tax';
export * from './quote-totals';
export * from './quote-fixed';
export * from './deposit';
export * from './due-now';
export * from './lead-pipeline';
export * from './wo-stages';
export * from './job-costing';
export * from './status-colors';
export * from './lead-list';
export * from './lead-phone';
// The app at 355eda6 (December 2026): payment terms, stock that follows the stage, bundle areas.
export * as PaymentTerms from './payment-terms';
export * from './wo-stock';
export * from './bundles';
export * from './wo-page';
export * from './money-rules';
