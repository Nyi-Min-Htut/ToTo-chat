import { expect, test } from "bun:test";
import { startupDiagnostic } from "./errors";

test("startup diagnostics retain the driver failure and redact MongoDB credentials", () => {
  const uri = "mongodb+srv://example-user:example%40password@example.invalid/chat";
  const error = new Error(
    `querySrv ENOTFOUND example.invalid\n${uri} example-user example%40password example@password`,
  );
  error.name = "MongoServerSelectionError";
  const diagnostic = startupDiagnostic(error, uri);
  expect(diagnostic).toContain("MongoServerSelectionError: querySrv ENOTFOUND example.invalid");
  expect(diagnostic).not.toContain("mongodb+srv://");
  expect(diagnostic).not.toContain("example-user");
  expect(diagnostic).not.toContain("example%40password");
  expect(diagnostic).not.toContain("example@password");
  expect(diagnostic).not.toContain("\n");
});
