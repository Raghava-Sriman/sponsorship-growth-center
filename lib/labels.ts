// Plain names for the decision flags. The internal name (the bet number and rule) stays available as a tooltip.
const FLAG_NAMES: Record<string, string> = {
  pace: 'Deals against the season pace', cash_plan: 'Cash against plan', payment_terms: 'Shorter payment terms', payment_on_time: 'Invoices paid on time',
  seven_day: 'Send proposals within 7 days', seven_day_coverage: 'Every qualified brand gets a proposal', idle_qualified: 'Qualified brands with no deal',
  warm_intros: 'Warm introductions', addons: 'Paid-for-results add-ons', inbound_page: 'Brands coming to us',
};
export const flagName = (key: string, fallback: string) => FLAG_NAMES[key] ?? fallback;
