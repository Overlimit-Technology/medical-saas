// Tipos mínimos de pngjs (viene como dependencia de otra librería y no trae los suyos).
declare module "pngjs" {
  export class PNG {
    constructor(options: { width: number; height: number });
    width: number;
    height: number;
    data: Buffer;
    static sync: { write(png: PNG): Buffer };
  }
}
