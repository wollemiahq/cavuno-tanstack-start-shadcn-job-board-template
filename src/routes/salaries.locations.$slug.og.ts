/** 1200×630 location salary share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import { getBoard } from '../lib/board';
import { serveSalaryOg } from '../lib/salary-og-route';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

export const Route = createFileRoute('/salaries/locations/$slug/og')({
  server: {
    handlers: {
      GET: ({ params }) =>
        serveSalaryOg(async (language) => {
          const salary = await getBoard().salaries.locations.retrieve(
            params.slug,
            { locale: language },
          );
          const localeOpt = isLocale(language)
            ? { locale: language }
            : undefined;
          return {
            title: m.salaryDetail_placeHeading(
              { place: salary.placeName },
              localeOpt,
            ),
            overallSalary: salary.overallSalary,
            currency: salary.currency,
          };
        }),
    },
  },
});
