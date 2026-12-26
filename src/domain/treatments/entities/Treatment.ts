export type Treatment = {
  id: string;
  name: string;
  price: number;
  fonasaCode?: string | null;
  /** CR04: días entre controles (null = sin control). */
  controlEveryDays?: number | null;
  /** 3.2: abono al reservar (FIXED en CLP o PERCENT del precio). */
  depositMode?: string | null;
  depositValue?: number | null;
  /** Quién lo hace (src/lib/booking/areas.ts). null = cualquier profesional. */
  area?: string | null;
};
