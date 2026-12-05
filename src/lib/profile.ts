import type { RoleId } from "./roles";
import type { SectorId } from "./sectors";

/** Oturumdan türetilen profil şekli (yalnızca tip; tarayıcıda saklanmaz). */
export interface AbysProfile {
  companyName: string;
  sectorId: SectorId;
  roleId: RoleId;
}
