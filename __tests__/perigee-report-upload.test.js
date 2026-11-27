/** Uploading a finished InSAR report from Perigee's Reports tab (moved from the admin form). */
jest.mock("@/lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("@/components/Reusable/useUserSite", () => ({ useUserSite: () => ({}) }));
import { kindOf, reportRecord } from "@/components/Perigee/report/UploadReportSheet";

const file = { name: "20261130_Telfer_InSAR_Bulletin.pdf", size: 3 * 1048576 };

test("the file name says whether it is a bulletin or a monthly report", () => {
  expect(kindOf(file.name)).toBe("bulletin");
  expect(kindOf("2026-11_Telfer_Monthly_Report_Nov.pdf")).toBe("deformation");
});

test("the record goes where the admin form put it: the site's folder in Reports, type insar", () => {
  const row = reportRecord({ siteId: 1, file, kind: "bulletin", title: " ", description: " x ", date: "2026-11-27", by: "A" });
  expect(row).toEqual({
    title: "Bulletin", filename: "1/20261130_Telfer_InSAR_Bulletin.pdf", description: "x", type: "insar",
    category: "deformation", status: "Completed", date: "2026-11-27", generatedby: "A", size: "3.00 MB", client_id: 1,
  });
});
