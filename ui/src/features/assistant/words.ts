import { t } from "../../i18n";

/** What to call the program that made an addition. */
export const clientName = (client: string) => client.trim() || t().mcp.someProgram;

export const placeName = (place: string[]) => place.join(t().common.path);
