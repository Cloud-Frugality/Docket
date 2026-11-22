// The checks made on every uploaded file before it is filed, as the Upload
// Security setting lists them. The keys mirror UPLOAD_CHECKS in
// supabase/functions/_shared/file-inspection.ts (drift-tested); the server
// does the checking, this is only how each one is described.

export const UPLOAD_CHECKS = [
  {
    key: 'contents',
    label: 'Contents Match the Name',
    what: 'Refuses a file that is not what its name says, such as a program renamed to end in .pdf, and one too damaged to read.',
    how: 'Every kind of file starts with its own marker. The first bytes are read and compared with what the name promises.',
  },
  {
    key: 'macros',
    label: 'Macros',
    what: 'Refuses Word, Excel, PowerPoint, Visio and OpenDocument files that carry macros.',
    how: 'The list of parts inside the file is read for a macro project. The macros themselves are never run.',
  },
  {
    key: 'pdf_scripts',
    label: 'Scripts in PDFs',
    what: 'Refuses a PDF that runs a script or launches a program when it is opened.',
    how: 'The PDF is read for script and launch actions, including in its compressed parts and under disguised names.',
  },
  {
    key: 'programs',
    label: 'Programs Inside Documents',
    what: 'Refuses an Office file with a program packed inside it.',
    how: 'The list of parts inside the file is read for anything that runs, such as .exe, .bat or .js.',
  },
  {
    key: 'templates',
    label: 'Templates Fetched from Elsewhere',
    what: 'Refuses a Word file that fetches its template over a network when opened. A template on the author\'s own disk is fine.',
    how: "The file's settings are read for a template address on the web or a network share.",
  },
  {
    key: 'rtf_objects',
    label: 'Objects in Rich Text',
    what: 'Refuses a rich text (.rtf) file with an object embedded in it.',
    how: 'The text is read for the markers that begin an embedded object.',
  },
  {
    key: 'locked',
    label: 'Password-Protected Files',
    what: 'Refuses a password-protected PDF or Office file, because nothing inside it can be checked.',
    how: 'A locked file says so in a part that is never locked. Off, these files are stored without any of the checks above.',
  },
] as const

export type UploadCheck = (typeof UPLOAD_CHECKS)[number]['key']
