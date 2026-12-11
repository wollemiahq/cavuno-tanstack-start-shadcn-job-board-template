/** 1200×630 skill salary share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import { getBoard } from '../lib/board';
import { serveSalaryOg } from '../lib/salary-og-route';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

export const Route = createFileRoute('/salaries/skills/$slug/og')({
  server: {
    handlers: {
      GET: ({ params }) =>
        serveSalaryOg(async (language) => {
          const salary = await getBoard().salaries.skills.retrieve(
            params.slug,
            { locale: language },
          );
          const localeOpt = isLocale(language)
            ? { locale: language }
            : undefined;
          return {
            title: m.salaryDetail_skillHeading(
              { skill: salary.skillName },
              localeOpt,
            ),
            overallSalary: salary.overallSalary,
            currency: salary.currency,
          };
        }),
    },
  },
});
