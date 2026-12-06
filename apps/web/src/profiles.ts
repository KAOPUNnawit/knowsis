import { MDCU_MEDICINE, type SpecialtyProfile, parseProfile } from '@knowsis/core';
import { computed, ref, watch } from 'vue';

// Every file under data/profiles is a Specialty profile. A bad one stops the app and names its file and field.
const files = import.meta.glob<unknown>('../../../data/profiles/*.json', { eager: true, import: 'default' });
export const PROFILES: SpecialtyProfile[] = Object.entries(files).map(([path, data]) => parseProfile(data, path.split('/').pop()!));

/** The profile new handouts are made with; MDCU medicine until a person picks another. */
const stored = localStorage.getItem('knowsis.profile');
// A stored choice whose file was removed falls back to MDCU medicine, so the picker shows what new handouts use.
export const profileId = ref(PROFILES.some((p) => p.id === stored) ? stored! : MDCU_MEDICINE.id);
watch(profileId, (id) => localStorage.setItem('knowsis.profile', id));
export const profile = computed(() => PROFILES.find((p) => p.id === profileId.value) ?? MDCU_MEDICINE);
