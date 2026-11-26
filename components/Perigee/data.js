"use client";
import { useMemo } from "react";

/**
 * The one place the Perigee views get their data from.
 *
 * NOT CONNECTED YET. The Perigee worker has not delivered its deformation exports, so this
 * hook returns the empty shape below and every tab renders an honest empty state. Nothing
 * here may invent a value (spec v9: "never invent values; use [n] placeholders").
 *
 * When data exists, replace the body with Supabase reads (same shape) - the tabs do not change.
 *
 * folders[]   { id, name, kind:'wall'|'dump' }                      open folder tabs (badge letter + colour)
 * passes[]    { date: 'YYYY-MM-DD' }                               acquisitions of the active folder
 * tracks[]    { id, label, published }                             satellite tracks
 * bounds      [[w,s],[e,n]]                                        for the map's Fit button
 * context     { los, track, reference, acquisitions, preliminary } line above the Analysis table
 * items[]     { id, name, type, color, velocity, sigma, displacement, measured, confidence, status,
 *               watch, recent, signal, passes, series: [{date, value}], alarm? }
 * quality     { folderName, grade, summary, counts:{optimal,acceptable,suboptimal,critical},
 *               updated, span, satellite, coverage, coverageNote, coverageGrade, noiseFloor,
 *               actions:[{id,title,reason,button}], provenance:{method,codeVersion,mode,reference,filedUnder},
 *               checks:[{name,status,reason}], history:[{when,what,who}] }
 * reports[]   { id, title, folder, type, status:'draft'|'sent', automatic, upcoming, period, created,
 *               pageCount, warning, thumb, pages:[url], pdfUrl }
 * manage      { state:'none'|'good'|'decisions'|'running'|'problem', context, detail, progress, step,
 *               problem:{title,detail,retryAt}, needs:[{id,title,reason,button,info?}],
 *               pipeline:{area|collect|pairs|series|reference|publish: {status:'done'|'warn'|'active'|'failed', detail}},
 *               tiles:{tracks:[{id,label,detail,published}], credits:{left,total}, data:{span,passes,pairs,results},
 *                      automatic:{on,note}}, area:{...}, plan?:{id,title,credits,...}, history:[], documents:[] }
 * notifications[] { id, text, time }
 */
export const EMPTY = {
  folders: [], passes: [], tracks: [], context: null, items: [], quality: null,
  reports: [], manage: { state: "none", needs: [], history: [] }, notifications: [],
};

export function usePerigeeData() {
  return useMemo(() => ({ data: EMPTY, connected: false }), []);
}

export function NotConnected({ t, what }) {
  return (
    <div style={{ padding: 24, color: t.sub, fontSize: 14 }}>
      No {what} yet. Perigee data is not connected to this site; nothing is shown rather than an invented value.
    </div>
  );
}
