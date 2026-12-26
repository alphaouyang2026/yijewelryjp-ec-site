import { Duration } from 'aws-cdk-lib';
import type { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import {
  Alarm,
  ComparisonOperator,
  MathExpression,
  Stats,
  TreatMissingData,
  type IMetric,
} from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import type { IFunction } from 'aws-cdk-lib/aws-lambda';
import { FilterPattern, MetricFilter, type ILogGroup } from 'aws-cdk-lib/aws-logs';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { Construct } from 'constructs';
import type { DeployConfig } from './config';

type AlertsProps = {
  config: DeployConfig;
  api: IFunction;
  /** The function's log group, in Lambda's JSON format. */
  apiLogs: ILogGroup;
  httpApi: HttpApi;
};

/**
 * What tells the owner that something is wrong, by email to ALERT_EMAIL: an
 * alarm each for the function's own errors, the API's 5xx answers and payment
 * events that failed; and, with MONTHLY_BUDGET_USD, a budget of the AWS
 * account. What each means and what to do is in the README ("告警与日志").
 * Without ALERT_EMAIL only the metric of failed payment events is made.
 */
export class Alerts extends Construct {
  constructor(scope: Construct, id: string, { config, api, apiLogs, httpApi }: AlertsProps) {
    super(scope, id);

    // The event the API logs for every failure that may concern a payment
    // (packages/api/src/ordering/application/payment-events.ts).
    const failedPaymentEvents = new MetricFilter(this, 'FailedPaymentEvents', {
      logGroup: apiLogs,
      filterPattern: FilterPattern.stringValue('$.message.event', '=', 'payment_event_failed'),
      metricNamespace: `YiJewelry/${config.stage}`,
      metricName: 'FailedPaymentEvents',
      metricValue: '1',
    });

    if (!config.alertEmail) return;

    // Not encrypted: CloudWatch cannot publish to a topic encrypted with the
    // AWS managed key, and alarms carry no customer details.
    const topic = new Topic(this, 'Topic', { displayName: `YI Jewelry alerts (${config.stage})` });
    topic.addSubscription(new EmailSubscription(config.alertEmail));
    /** Emails once `metric` reaches the threshold in one period. No data means nothing happened, which is fine. */
    const alarm = (alarmId: string, metric: IMetric, options: { threshold: number; alarmDescription: string }) =>
      new Alarm(this, alarmId, {
        metric,
        ...options,
        evaluationPeriods: 1,
        comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: TreatMissingData.NOT_BREACHING,
      }).addAlarmAction(new SnsAction(topic));

    // Errors the API answers with a 500 are not among these: only a timeout,
    // a crash, or an instance that cannot start (say, it cannot read a secret).
    alarm('FunctionErrors', api.metricErrors({ period: Duration.minutes(5), statistic: Stats.SUM }), {
      threshold: 1,
      alarmDescription: `${config.stage}: the API function timed out, crashed or could not start. See README.`,
    });

    // The shop has few visitors, so one stray error may be all of the
    // requests: the percentage counts only from 3 errors on.
    const serverErrors = new MathExpression({
      expression: 'IF(errors >= 3, 100 * errors / requests, 0)',
      usingMetrics: {
        errors: httpApi.metricServerError({ statistic: Stats.SUM }),
        requests: httpApi.metricCount({ statistic: Stats.SUM }),
      },
      period: Duration.minutes(15),
      label: '5xx (%)',
    });
    alarm('ServerErrors', serverErrors, {
      threshold: 5,
      alarmDescription: `${config.stage}: 5% or more of the API's answers in 15 minutes, at least 3, were server errors (5xx). See README.`,
    });

    alarm('PaymentEventFailures', failedPaymentEvents.metric({ period: Duration.minutes(5), statistic: Stats.SUM }), {
      threshold: 1,
      alarmDescription: `${config.stage}: a payment event from Stripe failed; a payment may not be recorded. See README.`,
    });

    if (config.monthlyBudgetUsd !== undefined) monthlyBudget(this, config.monthlyBudgetUsd, config.alertEmail);
  }
}

/**
 * The whole AWS account's monthly budget, both stages included: emails at 80%
 * and 100% spent, and when more than 100% is forecast.
 */
function monthlyBudget(scope: Construct, usd: number, email: string) {
  const notifyAbove = (notificationType: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
    notification: { notificationType, comparisonOperator: 'GREATER_THAN', threshold, thresholdType: 'PERCENTAGE' },
    subscribers: [{ subscriptionType: 'EMAIL', address: email }],
  });
  new CfnBudget(scope, 'MonthlyBudget', {
    budget: { budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: usd, unit: 'USD' } },
    notificationsWithSubscribers: [notifyAbove('ACTUAL', 80), notifyAbove('ACTUAL', 100), notifyAbove('FORECASTED', 100)],
  });
}
