import type { Spec } from '../../shared/contract.ts';

/** Validates a spec sent by the browser. Returns the clean spec or a list of problems. */
export function parseSpec(value: unknown): { spec: Spec } | { problems: string[] } {
  const problems: string[] = [];
  const input = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;

  const text = (key: string, max: number): string => {
    const field = input[key];
    if (typeof field !== 'string' || field.trim() === '') {
      problems.push(`${key} is required`);
      return '';
    }
    if (field.length > max) problems.push(`${key} must be at most ${max} characters`);
    return field.trim();
  };

  const functionName = text('functionName', 60);
  const signature = text('signature', 200);
  const description = text('description', 1000);

  if (functionName && !/^[A-Za-z_$][\w$]*$/.test(functionName)) {
    problems.push('functionName must be a valid identifier');
  }
  if (functionName && signature && !signature.startsWith(`${functionName}(`)) {
    problems.push('signature must start with the function name, e.g. "slugify(input: string): string"');
  }

  const rawCriteria = input['criteria'];
  const criteria = Array.isArray(rawCriteria)
    ? rawCriteria.filter((c): c is string => typeof c === 'string').map((c) => c.trim()).filter(Boolean)
    : [];
  if (criteria.length === 0) problems.push('at least one acceptance criterion is required');
  if (criteria.length > 10) problems.push('at most 10 acceptance criteria');
  if (criteria.some((c) => c.length > 300)) problems.push('each criterion must be at most 300 characters');

  return problems.length ? { problems } : { spec: { functionName, signature, description, criteria } };
}
