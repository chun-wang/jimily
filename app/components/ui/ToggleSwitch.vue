<script setup lang="ts">
const model = defineModel<boolean>({ default: false });

withDefaults(
  defineProps<{
    disabled?: boolean;
  }>(),
  { disabled: false },
);
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="model"
    :disabled="disabled"
    class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
    :class="model ? 'bg-primary-600' : 'bg-secondary-300 dark:bg-secondary-600'"
    @click="model = !model"
  >
    <span
      class="inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200"
      :class="model ? 'translate-x-6' : 'translate-x-1'"
    />
  </button>
</template>
