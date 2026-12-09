/** What a person gives, what Knowsis does, what they check and what they get, for each pillar's start screen. Plain words, in order. */
export type HowStep = { title: string; text: string };

export const HOW: Record<'lecture' | 'deck' | 'handout', readonly HowStep[]> = {
  lecture: [
    { title: 'You give', text: 'A public YouTube lecture link. If the Companion runs on your computer, a lecture file works too. An AI connection must be set up.' },
    { title: 'Knowsis does', text: 'It transcribes the lecture, then writes chapters, a summary, a glossary and a quiz whose answers jump to the moment taught. It flags moments where the lecturer may have been wrong.' },
    { title: 'You check', text: 'Each flagged moment shows on the timeline. You approve and pin each fix, or dismiss it. Only the fixes you pin go into the YouTube description.' },
    { title: 'You get', text: 'Captions, notes to download or print, a YouTube description to copy, and a Lecture Format file. Knowsis posts nothing to YouTube.' },
  ],
  deck: [
    { title: 'You give', text: 'Your lecture handouts and lab manuals as PDFs, and a course name. Past papers and answer keys are optional. An AI connection must be set up.' },
    { title: 'Knowsis does', text: 'It plans one section per lecture and lab, writes short concept cards with blanks on whole slides, and places past-paper items after the card they test. It then adds answers, Thai and tutor layers, and checks every line blind against its slides.' },
    { title: 'You check', text: 'You approve, edit or reject each Flag the check raises, on the Review screen. Printing and publishing stay locked until every high-severity Flag has a decision.' },
    { title: 'You get', text: 'A student deck and a tutor deck to preview, the AC-based learning PDF and the Tutor PDF to print, and a ZIP or a GitHub Pages site. Nothing goes online until you publish.' },
  ],
  handout: [
    { title: 'You give', text: 'A lecture PDF, or 10 to 20 PDFs to queue as a block. Past papers and answer keys are optional. An AI connection must be set up.' },
    { title: 'Knowsis does', text: 'It reads the printed slide numbers, plans one topic per page in the lecturer’s order, and writes each page with bullets that cite their slides, tape targets and past-paper items. A verifier then checks every claim blind.' },
    { title: 'You check', text: 'You approve, edit or reject each Flag the check raises. Printing stays locked until every high-severity Flag has a decision.' },
    { title: 'You get', text: 'Pages to preview and print to PDF for GoodNotes. The Review screen can also publish a study page, download a ZIP or make an Anki deck. Nothing is published until you do it.' },
  ],
};
