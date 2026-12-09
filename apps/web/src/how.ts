/** What a person gives, what Knowsis does, what they check and what they get, for each pillar's start screen. Plain words, in order. */
export type HowStep = { title: string; text: string };

export const HOW: Record<'lecture' | 'deck' | 'handout', readonly HowStep[]> = {
  lecture: [
    { title: 'You give', text: 'A public YouTube lecture link, and a Google Gemini key to transcribe it. With the Companion running on your computer, it transcribes the link or a lecture file instead. Either way you need an AI connection.' },
    { title: 'Knowsis does', text: 'It transcribes the lecture, then writes chapters, a summary, a glossary and a quiz that links each question to the moment taught. It flags moments where the lecturer may have been wrong.' },
    { title: 'You check', text: 'Each flagged moment shows on the timeline. You approve and pin a suggested fix, or dismiss the flag. Only pinned fixes go into the YouTube description.' },
    { title: 'You get', text: 'Captions, notes to download or print, a YouTube description to copy, and a Lecture Format file. Knowsis posts nothing to YouTube.' },
  ],
  deck: [
    { title: 'You give', text: 'Your lecture handouts and lab manuals as PDFs, and the course name. Past papers and answer keys are optional. You need an AI connection first.' },
    { title: 'Knowsis does', text: 'It plans one section per lecture and lab, writes short cards with blanks on whole slides, and puts each past-paper item after the card it tests. Then a model checks every line blind, from another AI family when you connect two AI keys.' },
    { title: 'You check', text: 'On the Review screen you approve, edit or reject each Flag. Printing and publishing stay locked until every high-severity Flag has a decision.' },
    { title: 'You get', text: 'A student deck and a tutor deck, the AC-based learning PDF and the Tutor PDF to print, and a ZIP or a GitHub Pages site when you publish.' },
  ],
  handout: [
    { title: 'You give', text: 'A lecture PDF. Past papers and answer keys are optional. You need an AI connection first.' },
    { title: 'Knowsis does', text: 'It plans one topic per page in the lecturer’s order and writes each page, every bullet citing its slide. Then a model checks every claim blind, from another AI family when you connect two AI keys.' },
    { title: 'You check', text: 'You approve, edit or reject each Flag the check raises. Printing and publishing stay locked until every high-severity Flag has a decision.' },
    { title: 'You get', text: 'Pages to print to PDF for GoodNotes. From the Review screen you can also publish a study page, download a ZIP or make an Anki deck.' },
  ],
};
