// Require closure, Admin or assigned Teacher, and a minimum of at least five before disclosing counts.
export type ClosedFormScope = Readonly<{
  formId: string;
  minimum: number;
}>;
