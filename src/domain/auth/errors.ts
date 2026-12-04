/** PS06: la contraseña fue correcta pero falta el código del segundo factor. */
export class TwoFactorRequiredError extends Error {
  constructor(readonly canRemember: boolean) {
    super("Falta el código del segundo factor.");
    this.name = "TwoFactorRequiredError";
  }
}
