import { useCallback, useEffect, useState } from 'react';

import {
  getCompany,
  getCompanySalarySummary,
  listCompanyJobs,
} from '../server/queries';

import type { PublicCompanyDetail } from '@cavuno/board';

type CompanySalarySummaryResult = Awaited<
  ReturnType<typeof getCompanySalarySummary>
>;

const EMPTY_SALARY_SUMMARY: CompanySalarySummaryResult = {
  overallSalary: null,
  byCategory: [],
  currency: null,
};

export type SelectedCompanyState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  company?: PublicCompanyDetail;
  jobs?: Awaited<ReturnType<typeof listCompanyJobs>>;
  salarySummary?: CompanySalarySummaryResult;
  error?: Error;
  retry: () => void;
};

export type SelectedCompanyDependencies = {
  getCompany: typeof getCompany;
  getCompanySalarySummary: typeof getCompanySalarySummary;
  listCompanyJobs: typeof listCompanyJobs;
};

const selectedCompanyDependencies: SelectedCompanyDependencies = {
  getCompany,
  getCompanySalarySummary,
  listCompanyJobs,
};

export function useSelectedCompany(
  companySlug?: string,
  dependencies: SelectedCompanyDependencies = selectedCompanyDependencies,
  options?: { hasSalaries?: boolean },
): SelectedCompanyState {
  const hasSalariesHint = options?.hasSalaries;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Omit<SelectedCompanyState, 'retry'>>({
    status: 'idle',
  });

  useEffect(() => {
    if (!companySlug) {
      setState({ status: 'idle' });
      return;
    }

    let cancelled = false;
    setState((previous) => ({
      status: 'loading',
      company: previous.company,
      jobs: previous.jobs,
      salarySummary: previous.salarySummary,
    }));

    const companyP = dependencies.getCompany({ data: { companySlug } });
    // Skip the salary summary RPC when the card already tells us the company
    // has 0 salary samples (95%+ of companies). When `hasSalaries` is true,
    // fetch in parallel; when omitted, gate on `company.salarySampleCount`.
    const salarySummaryP: Promise<CompanySalarySummaryResult> =
      hasSalariesHint === false
        ? Promise.resolve(EMPTY_SALARY_SUMMARY)
        : hasSalariesHint === true
          ? dependencies.getCompanySalarySummary({ data: { companySlug } })
          : companyP.then((company) =>
              (company.salarySampleCount ?? 0) > 0
                ? dependencies.getCompanySalarySummary({
                    data: { companySlug },
                  })
                : EMPTY_SALARY_SUMMARY,
            );

    void Promise.all([
      companyP,
      dependencies.listCompanyJobs({ data: { companySlug, limit: 4 } }),
      salarySummaryP,
    ])
      .then(([company, jobs, salarySummary]) => {
        if (!cancelled) {
          setState({ status: 'ready', company, jobs, salarySummary });
        }
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setState((previous) => ({
          status: 'error',
          company: previous.company,
          jobs: previous.jobs,
          salarySummary: previous.salarySummary,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [attempt, companySlug, dependencies, hasSalariesHint]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, retry };
}
