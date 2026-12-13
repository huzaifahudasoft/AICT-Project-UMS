// Derive the program from the student, never from an untrusted selector.
export type StudentWindowScope = Readonly<{
  studentId: string;
  programId: string;
  termId: string;
}>;
