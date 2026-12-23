/** Rediseño fase 5 · Conectar Reportes con Power BI, Excel o Google Sheets: tablas y textos para copiar. */
export const REPORT_TABLES = [
  { key: "citas", label: "Citas", columns: ["sede", "fecha", "dia", "hora", "estado", "profesional", "tratamiento", "convenio", "como_llego", "minutos", "primera_vez"] },
  { key: "ingresos", label: "Ingresos y gastos", columns: ["sede", "fecha", "tipo", "monto", "profesional", "tratamiento", "convenio", "medio_de_pago", "categoria_gasto"] },
  { key: "tratamientos", label: "Tratamientos por mes", columns: ["sede", "mes", "tratamiento", "atenciones", "no_vinieron", "cobrado"] },
  { key: "insumos", label: "Insumos", columns: ["sede", "insumo", "unidad", "quedan", "minimo", "dias_que_alcanza", "costo_unidad", "valor", "usado_90_dias", "proveedor"] },
  { key: "sedes", label: "Sedes", columns: ["sede", "ciudad", "boxes"] },
] as const;
export type ReportTable = (typeof REPORT_TABLES)[number]["key"];
export const isReportTable = (s: string): s is ReportTable => REPORT_TABLES.some((t) => t.key === s);

/** Consulta para pegar en Power BI o Excel. La llave va en el encabezado, nunca en la dirección. */
export function powerQuery(origin: string, key: string, table: ReportTable) {
  const columns = REPORT_TABLES.find((t) => t.key === table)!.columns.length;
  return `let
  Datos = Web.Contents("${origin}", [RelativePath="api/v1/reports/${table}", Headers=[Authorization="Bearer ${key}"]]),
  Tabla = Table.PromoteHeaders(Csv.Document(Datos, [Delimiter=",", Columns=${columns}, Encoding=65001, QuoteStyle=QuoteStyle.Csv]), [PromoteAllScalars=true])
in
  Tabla`;
}

/** Código para Google Sheets (Extensiones › Apps Script): llena una hoja por tabla. */
export function sheetsScript(origin: string, key: string) {
  return `function actualizarZensya() {
  const tablas = ${JSON.stringify(REPORT_TABLES.map((t) => t.key))};
  const libro = SpreadsheetApp.getActive();
  tablas.forEach(function (t) {
    const r = UrlFetchApp.fetch("${origin}/api/v1/reports/" + t, { headers: { Authorization: "Bearer ${key}" } });
    const filas = Utilities.parseCsv(r.getContentText());
    const hoja = libro.getSheetByName(t) || libro.insertSheet(t);
    hoja.clearContents();
    hoja.getRange(1, 1, filas.length, filas[0].length).setValues(filas);
  });
}`;
}
