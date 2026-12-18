import { stockFeatures } from "@tanstack/react-table";
import type { ColumnDef, RowData } from "@tanstack/react-table";

export const _features = stockFeatures;
/** A column definition for rows of type T. */
export type Col<T extends RowData> = ColumnDef<typeof _features, T>;
