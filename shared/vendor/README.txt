Pustaka pihak ketiga yang dihos sendiri (CSP script-src 'self', tiada CDN).
- jsPDF 2.5.1 (MIT) - jspdf.umd.min.js
- jspdf-autotable 3.5.28 (MIT) - jspdf.plugin.autotable.min.js
Versi sama dengan sistem ClaimPro lama. Dimuat secara malas (hanya bila pengguna tekan Eksport PDF).
Kemas kini: npm pack jspdf@<versi> jspdf-autotable@<versi>, salin fail dist/*.min.js dan LICENSE.

- pdf.js 4.10.38 (Apache-2.0, Mozilla) - pdfjs/pdf.min.mjs, pdfjs/pdf.worker.min.mjs, pdfjs/standard_fonts/
  Binaan "legacy" (sokong Safari/Chrome telefon lebih lama). Dimuat secara malas oleh shared/ui/fileviewer.js
  bila pengguna buka sijil PDF. Kemas kini: npm pack pdfjs-dist@<versi>, salin legacy/build/pdf.min.mjs,
  legacy/build/pdf.worker.min.mjs, standard_fonts/ dan LICENSE (sebagai LICENSE-pdfjs.txt).
