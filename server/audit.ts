import { storage } from "./storage";
import type { InsertActivityLog } from "@shared/schema";

export async function logActivity(entry: InsertActivityLog): Promise<void> {
  try {
    await storage.createActivityLog(entry);
  } catch (err) {
    console.error("[ActivityLog] Failed to record activity:", err);
  }
}
