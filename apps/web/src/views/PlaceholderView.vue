<script setup lang="ts">
defineProps<{ title: string; note: string; screen?: string }>();
const repo = 'https://github.com/KAOPUNnawit/synapse';
</script>

<template>
  <header class="head">
    <div>
      <p class="eyebrow">Coming soon</p>
      <h1>{{ title }}</h1>
      <p class="lede">{{ note }}</p>
    </div>
  </header>
  <section class="sheet pad section">
    <p>
      This screen is designed and waiting for its ticket.
      <template v-if="screen">
        See the drawn screen in
        <a :href="`${repo}/blob/main/docs/design/screens/${screen}.html`">docs/design/screens/{{ screen }}.html</a>
        and the work in
      </template>
      <template v-else>Follow the work in</template>
      <a :href="`${repo}/issues`">the issue tracker</a>.
    </p>
  </section>
</template>
