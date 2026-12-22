// @ts-check
import { defineConfig } from 'astro/config';

import mdx from '@astrojs/mdx';

// https://astro.build/config
export default defineConfig({
  integrations: [mdx()],
  site: 'https://simonexsun.com',
  // The work page is now part of the homepage; keep old links working.
  redirects: { '/work': '/#work' },
});
