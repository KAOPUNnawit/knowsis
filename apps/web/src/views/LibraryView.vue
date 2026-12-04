<script setup lang="ts">
// Phase 0 shell: the courses come from the real MDCU material this project started from.
const courses = [
  { code: 'CVS I', subject: 'cvs', name: 'Cardiovascular System I', items: ['Peer tutoring deck: 54 concept cards, 223 questions', 'Tutoring video CVS EP.1'] },
  { code: 'RS I', subject: 'resp', name: 'Respiratory System I', items: ['Peer tutoring deck', 'Case: idiopathic pulmonary fibrosis', 'Game: PFT Labyrinth Escape'] },
  { code: 'NS I', subject: 'ns', name: 'Nervous System I', items: ['Peer tutoring deck', 'Spot trainer: 96 structures in 7 labs'] },
  { code: 'GI I', subject: 'gi', name: 'Alimentary System I', items: ['19 follow-along handouts', 'Interactive study pages'] },
];
</script>

<template>
  <header class="head">
    <div>
      <p class="eyebrow">Library · preview build</p>
      <h1>Library</h1>
      <p class="lede">
        Every handout, deck, lecture and game built for your courses, and what still needs a person's review before
        classmates see it. This preview shows the layout; the pipelines arrive with the Phase 1 tickets.
      </p>
    </div>
  </header>

  <section class="section" aria-labelledby="courses-h">
    <div class="section-h">
      <h2 id="courses-h">Courses</h2>
      <span class="muted">Year 1 · MDCU</span>
    </div>
    <div class="leaves">
      <article v-for="course in courses" :key="course.code" class="leaf" :data-subject="course.subject">
        <div class="body">
          <span class="code">{{ course.code }}</span>
          <h3>{{ course.name }}</h3>
          <ul>
            <li v-for="line in course.items" :key="line">{{ line }}</li>
          </ul>
        </div>
        <span class="margin" aria-hidden="true"></span>
      </article>
    </div>
  </section>
</template>
