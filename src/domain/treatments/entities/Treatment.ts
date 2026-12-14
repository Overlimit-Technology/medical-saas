export type Treatment = {
  id: string;
  name: string;
  price: number;
  fonasaCode?: string | null;
  /** CR04: días entre controles (null = sin control). */
  controlEveryDays?: number | null;
};
