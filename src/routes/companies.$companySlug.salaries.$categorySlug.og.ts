/** 1200×630 company category salary share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import { getBoard } from '../lib/board';
import { serveSalaryOg } from '../lib/salary-og-route';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

export const Route = createFileRoute(
  '/companies/$companySlug/salaries/$categorySlug/og',
)({
  server: {
    handlers: {
      GET: ({ params }) =>
        serveSalaryOg(async (language) => {
          const board = getBoard();
          const [salary, company] = await Promise.all([
            board.companies.salaries.category(
              params.companySlug,
              params.categorySlug,
              { locale: language },
            ),
            board.companies.retrieve(params.companySlug).catch(() => null),
          ]);
          const localeOpt = isLocale(language)
            ? { locale: language }
            : undefined;
          return {
            title: m.companySalaries_categoryHeading(
              { category: salary.categoryName, company: salary.companyName },
              localeOpt,
            ),
            overallSalary: salary.overallSalary,
            currency: salary.currency,
            logoUrl: company?.logoUrl ?? null,
            logoFallbackName: salary.companyName,
          };
        }),
    },
  },
});
