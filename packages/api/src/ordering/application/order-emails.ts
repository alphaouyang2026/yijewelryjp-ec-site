import type { Locale } from '../../shared-kernel/locale';
import { textIn } from '../../shared-kernel/localized-text';
import { formatYen } from '../../shared-kernel/money';
import type { Email } from '../domain/mailer';
import {
  isCancelling,
  lineAmount,
  taxIncluded,
  type Carrier,
  type Customer,
  type FailedRefund,
  type Order,
  type RefundFailureReason,
  type Shipment,
  type ShippingAddress,
} from '../domain/order';
import { renderEmail, STORE_NAME, type EmailParagraph, type EmailSection } from './email-document';

/** The texts of the order confirmation in each locale. */
type ConfirmationTexts = {
  subject(orderNumber: string): string;
  greeting(name: string): string;
  intro: string[];
  orderNumber(orderNumber: string): string;
  lines: string;
  lineName(name: string, variant: string): string;
  subtotal(amount: string): string;
  shipping(amount: string): string;
  total(amount: string, tax: string): string;
  shippingAddress: string;
  recipient(name: string): string;
  orderPage: string;
  orderPageIntro: string;
  closing: string[];
};

const CONFIRMATION_TEXTS: Record<Locale, ConfirmationTexts> = {
  ja: {
    subject: (number) => `【${STORE_NAME}】ご注文ありがとうございます（ご注文番号 ${number}）`,
    greeting: (name) => `${name} 様`,
    intro: [`このたびは ${STORE_NAME} をご利用いただき、誠にありがとうございます。`, '以下の内容でご注文を承りました。'],
    orderNumber: (number) => `ご注文番号：${number}`,
    lines: 'ご注文内容',
    lineName: (name, variant) => (variant ? `${name}（${variant}）` : name),
    subtotal: (amount) => `小計：${amount}`,
    shipping: (amount) => `送料：${amount}`,
    total: (amount, tax) => `合計：${amount}（うち消費税 ${tax}）`,
    shippingAddress: 'お届け先',
    recipient: (name) => `${name} 様`,
    orderPage: 'ご注文状況',
    orderPageIntro: 'ご注文の状況は、下記のページからいつでもご確認いただけます。',
    closing: ['商品を発送しましたら、あらためてメールでお知らせいたします。', 'ご不明な点がございましたら、このメールにご返信ください。'],
  },
  zh: {
    subject: (number) => `【${STORE_NAME}】感谢您的订购（订单号 ${number}）`,
    greeting: (name) => `${name} 您好：`,
    intro: [`感谢您在 ${STORE_NAME} 购物。`, '我们已收到您的以下订单。'],
    orderNumber: (number) => `订单号：${number}`,
    lines: '订单内容',
    lineName: (name, variant) => (variant ? `${name}（${variant}）` : name),
    subtotal: (amount) => `小计：${amount}`,
    shipping: (amount) => `运费：${amount}`,
    total: (amount, tax) => `合计：${amount}（含消费税 ${tax}）`,
    shippingAddress: '收货地址',
    recipient: (name) => name,
    orderPage: '订单状态',
    orderPageIntro: '您可以随时通过以下页面查看订单状态。',
    closing: ['商品发货时，我们会再发邮件通知您。', '如有任何疑问，请直接回复此邮件。'],
  },
  en: {
    subject: (number) => `[${STORE_NAME}] Thank you for your order (Order ${number})`,
    greeting: (name) => `Dear ${name},`,
    intro: [`Thank you for shopping at ${STORE_NAME}.`, 'We have received your order as follows.'],
    orderNumber: (number) => `Order number: ${number}`,
    lines: 'Your order',
    lineName: (name, variant) => (variant ? `${name} (${variant})` : name),
    subtotal: (amount) => `Subtotal: ${amount}`,
    shipping: (amount) => `Shipping: ${amount}`,
    total: (amount, tax) => `Total: ${amount} (including ${tax} consumption tax)`,
    shippingAddress: 'Shipping address',
    recipient: (name) => name,
    orderPage: 'Order status',
    orderPageIntro: 'You can check the status of your order at any time on this page:',
    closing: ['We will email you again when your order ships.', 'If you have any questions, just reply to this email.'],
  },
};

/**
 * The order confirmation the customer gets once they have paid, in the
 * locale they ordered in: the order's lines, amounts and the tax included,
 * where it ships, and the link to the order page (`orderPageUrl`).
 */
export function orderConfirmationEmail(order: Order, customer: Customer, orderPageUrl: string): Email {
  const texts = CONFIRMATION_TEXTS[order.locale];
  const { name } = customer.shippingAddress;
  const sections: EmailSection[] = [
    { paragraphs: [[texts.greeting(name)], texts.intro, [texts.orderNumber(order.id)]] },
    { heading: texts.lines, paragraphs: lineParagraphs(order, order.locale) },
    { heading: texts.shippingAddress, paragraphs: [addressLines(customer, order.locale)] },
    { heading: texts.orderPage, paragraphs: [[texts.orderPageIntro], { link: orderPageUrl }] },
    { paragraphs: [texts.closing, [STORE_NAME]] },
  ];
  return renderEmail({ to: customer.email, subject: texts.subject(order.id), sections });
}

/** Who gets a notice to the owner, and the locale of the store settings it is in. */
export type OwnerNotice = { to: string; locale: Locale };

/** The texts of the new order notice in each locale. */
type NewOrderTexts = {
  subject(orderNumber: string, total: string): string;
  intro: string;
  customerLocale(name: string): string;
  customerContact: string;
};

const NEW_ORDER_TEXTS: Record<Locale, NewOrderTexts> = {
  ja: {
    subject: (number, total) => `【新規注文】ご注文番号 ${number}（合計 ${total}）`,
    intro: '新しいご注文のお支払いが完了しました。発送の準備をお願いします。',
    customerLocale: (name) => `お客様の言語：${name}`,
    customerContact: 'お客様の連絡先',
  },
  zh: {
    subject: (number, total) => `【新订单】订单号 ${number}（合计 ${total}）`,
    intro: '有一笔新订单已付款，请准备发货。',
    customerLocale: (name) => `顾客的语言：${name}`,
    customerContact: '顾客的联系方式',
  },
  en: {
    subject: (number, total) => `[New order] Order ${number} (total ${total})`,
    intro: 'A new order has been paid. Please prepare it for shipping.',
    customerLocale: (name) => `Customer’s language: ${name}`,
    customerContact: 'Customer’s contact details',
  },
};

/** Each locale's name, in each locale. */
const LOCALE_NAMES: Record<Locale, Record<Locale, string>> = {
  ja: { ja: '日本語', zh: '中国語', en: '英語' },
  zh: { ja: '日语', zh: '中文', en: '英语' },
  en: { ja: 'Japanese', zh: 'Chinese', en: 'English' },
};

/**
 * The new order notice the owner gets once the customer has paid, in the
 * owner's notice locale: the order, the customer's contact details and where
 * it ships.
 */
export function newOrderNoticeEmail(order: Order, customer: Customer, { to, locale }: OwnerNotice): Email {
  const confirmation = CONFIRMATION_TEXTS[locale];
  const texts = NEW_ORDER_TEXTS[locale];
  const sections: EmailSection[] = [
    {
      paragraphs: [
        [texts.intro],
        [confirmation.orderNumber(order.id), texts.customerLocale(LOCALE_NAMES[locale][order.locale])],
      ],
    },
    { heading: confirmation.lines, paragraphs: lineParagraphs(order, locale) },
    { heading: confirmation.shippingAddress, paragraphs: [addressLines(customer, locale)] },
    { heading: texts.customerContact, paragraphs: [[customer.email, ...(customer.phone ? [customer.phone] : [])]] },
  ];
  return renderEmail({ to, subject: texts.subject(order.id, formatYen(order.total)), sections });
}

/** The texts of the shipping notice in each locale. */
type ShippingTexts = {
  subject(orderNumber: string): string;
  intro: string[];
  shipment: string;
  carrier(name: string): string;
  trackingNumber(trackingNumber: string): string;
  closing: string[];
};

const SHIPPING_TEXTS: Record<Locale, ShippingTexts> = {
  ja: {
    subject: (number) => `【${STORE_NAME}】ご注文の商品を発送しました（ご注文番号 ${number}）`,
    intro: [`このたびは ${STORE_NAME} をご利用いただき、誠にありがとうございます。`, 'ご注文の商品を発送いたしました。'],
    shipment: '配送情報',
    carrier: (name) => `配送業者：${name}`,
    trackingNumber: (number) => `伝票番号：${number}`,
    closing: ['お届けまでいましばらくお待ちください。', 'ご不明な点がございましたら、このメールにご返信ください。'],
  },
  zh: {
    subject: (number) => `【${STORE_NAME}】您的订单已发货（订单号 ${number}）`,
    intro: [`感谢您在 ${STORE_NAME} 购物。`, '您订购的商品已经发货。'],
    shipment: '物流信息',
    carrier: (name) => `快递公司：${name}`,
    trackingNumber: (number) => `运单号：${number}`,
    closing: ['请耐心等待商品送达。', '如有任何疑问，请直接回复此邮件。'],
  },
  en: {
    subject: (number) => `[${STORE_NAME}] Your order has shipped (order ${number})`,
    intro: [`Thank you for shopping at ${STORE_NAME}.`, 'Your order is on its way.'],
    shipment: 'Delivery',
    carrier: (name) => `Carrier: ${name}`,
    trackingNumber: (number) => `Tracking number: ${number}`,
    closing: ['It will be with you soon.', 'If you have any questions, just reply to this email.'],
  },
};

/** Each carrier's name in each locale; 'other' is named by the owner. */
const CARRIER_NAMES: Record<Exclude<Carrier, 'other'>, Record<Locale, string>> = {
  yamato: { ja: 'ヤマト運輸', zh: '大和运输', en: 'Yamato Transport' },
  sagawa: { ja: '佐川急便', zh: '佐川急便', en: 'Sagawa Express' },
  japan_post: { ja: '日本郵便', zh: '日本邮政', en: 'Japan Post' },
};

/** The carrier of `shipment` by name, in `locale`. */
function carrierName(shipment: Shipment, locale: Locale): string {
  return shipment.carrier === 'other' ? (shipment.carrierName ?? '') : CARRIER_NAMES[shipment.carrier][locale];
}

/**
 * The shipping notice the customer gets once the owner has shipped the
 * order, in the locale they ordered in: the carrier and tracking number, the
 * order's lines, where it ships, and the link to the order page.
 */
export function shippingNoticeEmail(order: Order, customer: Customer, shipment: Shipment, orderPageUrl: string): Email {
  const confirmation = CONFIRMATION_TEXTS[order.locale];
  const texts = SHIPPING_TEXTS[order.locale];
  const sections: EmailSection[] = [
    { paragraphs: [[confirmation.greeting(customer.shippingAddress.name)], texts.intro, [confirmation.orderNumber(order.id)]] },
    {
      heading: texts.shipment,
      paragraphs: [[texts.carrier(carrierName(shipment, order.locale)), texts.trackingNumber(shipment.trackingNumber)]],
    },
    { heading: confirmation.lines, paragraphs: lineParagraphs(order, order.locale) },
    { heading: confirmation.shippingAddress, paragraphs: [addressLines(customer, order.locale)] },
    { heading: confirmation.orderPage, paragraphs: [[confirmation.orderPageIntro], { link: orderPageUrl }] },
    { paragraphs: [texts.closing, [STORE_NAME]] },
  ];
  return renderEmail({ to: customer.email, subject: texts.subject(order.id), sections });
}

/** The texts of the cancellation notice in each locale. */
type CancellationTexts = {
  subject(orderNumber: string): string;
  intro(refunded: string): string[];
  closing: string[];
};

const CANCELLATION_TEXTS: Record<Locale, CancellationTexts> = {
  ja: {
    subject: (number) => `【${STORE_NAME}】ご注文をキャンセルしました（ご注文番号 ${number}）`,
    intro: (refunded) => [
      `このたびは ${STORE_NAME} をご利用いただき、誠にありがとうございます。`,
      `ご注文をキャンセルし、お支払いいただいた ${refunded} を全額返金いたしました。`,
      'カード会社によっては、ご利用明細に反映されるまでお時間がかかる場合があります。',
    ],
    closing: ['ご不明な点がございましたら、このメールにご返信ください。'],
  },
  zh: {
    subject: (number) => `【${STORE_NAME}】您的订单已取消（订单号 ${number}）`,
    intro: (refunded) => [
      `感谢您在 ${STORE_NAME} 购物。`,
      `您的订单已取消，您支付的 ${refunded} 已全额退款。`,
      '退款显示在信用卡账单上所需的时间因发卡机构而异。',
    ],
    closing: ['如有任何疑问，请直接回复此邮件。'],
  },
  en: {
    subject: (number) => `[${STORE_NAME}] Your order has been cancelled (order ${number})`,
    intro: (refunded) => [
      `Thank you for shopping at ${STORE_NAME}.`,
      `Your order has been cancelled, and the ${refunded} you paid has been refunded in full.`,
      'Depending on your card issuer, it may take some time for the refund to appear on your statement.',
    ],
    closing: ['If you have any questions, just reply to this email.'],
  },
};

/**
 * The cancellation notice the customer gets once the owner has cancelled the
 * order, in the locale they ordered in: that it is cancelled and refunded in
 * full, the order's lines, and the link to the order page.
 */
export function cancellationNoticeEmail(order: Order, customer: Customer, orderPageUrl: string): Email {
  const confirmation = CONFIRMATION_TEXTS[order.locale];
  const texts = CANCELLATION_TEXTS[order.locale];
  const sections: EmailSection[] = [
    {
      paragraphs: [
        [confirmation.greeting(customer.shippingAddress.name)],
        texts.intro(formatYen(order.total)),
        [confirmation.orderNumber(order.id)],
      ],
    },
    { heading: confirmation.lines, paragraphs: lineParagraphs(order, order.locale) },
    { heading: confirmation.orderPage, paragraphs: [[confirmation.orderPageIntro], { link: orderPageUrl }] },
    { paragraphs: [texts.closing, [STORE_NAME]] },
  ];
  return renderEmail({ to: customer.email, subject: texts.subject(order.id), sections });
}

/** The texts of the refund failure notice in each locale. It names the admin's buttons as the admin does in that locale. */
type RefundFailureTexts = {
  subject(orderNumber: string, amount: string): string;
  intro: string;
  amount(amount: string): string;
  reason(reason: string): string;
  /** Why a refund failed, as Stripe explains each reason. */
  reasons: Record<RefundFailureReason, string>;
  toDo: string;
  /** What to do while the order is being cancelled. */
  whileCancelling: string[];
  otherwise: string[];
};

const REFUND_FAILURE_TEXTS: Record<Locale, RefundFailureTexts> = {
  ja: {
    subject: (number, amount) => `【返金失敗】ご注文番号 ${number}（${amount}）`,
    intro: 'Stripe での返金が失敗しました。返金しようとした金額は、ストアの Stripe 残高に戻ります。',
    amount: (amount) => `返金できなかった金額：${amount}`,
    reason: (reason) => `理由：${reason}`,
    reasons: {
      lost_or_stolen_card: '元のカードが紛失・盗難の届け出をされています',
      expired_or_canceled_card: '元のカードが有効期限切れか、解約されています',
      charge_for_pending_refund_disputed: '返金の処理中に、お客様がこの支払いに異議を申し立てました',
      insufficient_funds: 'Stripe の残高不足のため、45 日以上返金を処理できませんでした',
      declined: 'Stripe の提携金融機関が返金を拒否しました',
      merchant_request: 'ストアの依頼により返金が失敗しました',
      unknown: '原因は不明です',
    },
    toDo: '対応のお願い',
    whileCancelling: [
      'この注文はキャンセル中で、返金が済むまでキャンセルは完了しません。',
      '原因を解消してから（例：Stripe の残高を補充する）、管理画面の注文ページで「キャンセルを続ける」を押してください。改めて返金し、キャンセルを完了します。',
      '別の方法では返金しないでください。「キャンセルを続ける」と二重の返金になります。',
    ],
    otherwise: [
      'お客様に連絡し、銀行振込など別の方法で返金してください。',
      '対応が済んだら、管理画面の注文ページで「対応済みにする」を押してください。',
    ],
  },
  zh: {
    subject: (number, amount) => `【退款失败】订单号 ${number}（${amount}）`,
    intro: 'Stripe 上的退款失败，这笔金额会退回店铺的 Stripe 余额。',
    amount: (amount) => `未能退款的金额：${amount}`,
    reason: (reason) => `原因：${reason}`,
    reasons: {
      lost_or_stolen_card: '原卡已挂失或被盗',
      expired_or_canceled_card: '原卡已过期或已注销',
      charge_for_pending_refund_disputed: '退款处理中，顾客对这笔付款提出了争议',
      insufficient_funds: 'Stripe 余额不足，退款超过 45 天未能处理',
      declined: 'Stripe 的合作金融机构拒绝了退款',
      merchant_request: '应店铺要求，退款失败',
      unknown: '原因不明',
    },
    toDo: '需要您处理',
    whileCancelling: [
      '这个订单正在取消中，退款完成之前取消不会完成。',
      '请先处理失败原因（例如给 Stripe 余额充值），再到后台的订单页点击“继续取消”，会重新退款并完成取消。',
      '请不要用其他方式退款，否则点击“继续取消”后会退两次。',
    ],
    otherwise: ['请联系顾客，用银行转账等其他方式退款。', '处理完后，请到后台的订单页点击“标记为已处理”。'],
  },
  en: {
    subject: (number, amount) => `[Refund failed] Order ${number} (${amount})`,
    intro: 'A refund failed on Stripe. Its amount goes back to the store’s Stripe balance.',
    amount: (amount) => `Amount not refunded: ${amount}`,
    reason: (reason) => `Reason: ${reason}`,
    reasons: {
      lost_or_stolen_card: 'The original card was reported lost or stolen',
      expired_or_canceled_card: 'The original card has expired or was cancelled',
      charge_for_pending_refund_disputed: 'The customer disputed the payment while the refund was pending',
      insufficient_funds: 'The refund could not be processed for over 45 days, as the Stripe balance was insufficient',
      declined: 'Stripe’s partner bank declined the refund',
      merchant_request: 'The refund failed at the store’s request',
      unknown: 'The reason is unknown',
    },
    toDo: 'What to do',
    whileCancelling: [
      'This order is being cancelled, and the cancellation completes only once it is refunded.',
      'Deal with the cause (say, top up the Stripe balance), then press “Continue cancelling” on the order’s page in the admin. That refunds again and completes the cancellation.',
      'Do not refund the customer another way: with “Continue cancelling” they would be refunded twice.',
    ],
    otherwise: [
      'Contact the customer and refund them another way, such as by bank transfer.',
      'Then press “Mark resolved” on the order’s page in the admin.',
    ],
  },
};

/**
 * The notice the owner gets when a refund of an order's payment failed, in
 * the owner's notice locale: the order, the amount and why, how to
 * reach the customer, and what to do. Most often: refund them another way,
 * then mark it resolved in the admin. But while the order is being
 * cancelled: deal with the cause and continue the cancellation, which refunds
 * again; refunding another way as well would refund the customer twice.
 */
export function refundFailureNoticeEmail(order: Order, failure: FailedRefund, { to, locale }: OwnerNotice): Email {
  const texts = REFUND_FAILURE_TEXTS[locale];
  const { customer } = order;
  const sections: EmailSection[] = [
    {
      paragraphs: [
        [texts.intro],
        [
          CONFIRMATION_TEXTS[locale].orderNumber(order.id),
          texts.amount(formatYen(failure.amount)),
          texts.reason(texts.reasons[failure.reason]),
        ],
      ],
    },
    { heading: texts.toDo, paragraphs: [isCancelling(order) ? texts.whileCancelling : texts.otherwise] },
    ...(customer
      ? [
          {
            heading: NEW_ORDER_TEXTS[locale].customerContact,
            paragraphs: [[customer.shippingAddress.name, customer.email, ...(customer.phone ? [customer.phone] : [])]],
          },
        ]
      : []),
  ];
  return renderEmail({ to, subject: texts.subject(order.id, formatYen(failure.amount)), sections });
}

/** The order's lines, then its amounts and the tax included, in `locale`. */
function lineParagraphs(order: Order, locale: Locale): EmailParagraph[] {
  const texts = CONFIRMATION_TEXTS[locale];
  return [
    ...order.lines.map((line) => [
      texts.lineName(textIn(line.productName, locale), textIn(line.variantLabel, locale)),
      `${formatYen(line.unitPrice)} × ${line.quantity} = ${formatYen(lineAmount(line))}`,
    ]),
    [
      texts.subtotal(formatYen(order.subtotal)),
      texts.shipping(formatYen(order.shipping)),
      texts.total(formatYen(order.total), formatYen(taxIncluded(order.total))),
    ],
  ];
}

/** The address as a Japanese label has it: postal code, the address, the recipient, and their phone. */
function addressLines(customer: Customer, locale: Locale): EmailParagraph {
  const address: ShippingAddress = customer.shippingAddress;
  return [
    `〒${address.postalCode}`,
    `${address.prefecture}${address.city}${address.line1}${address.line2 ? ` ${address.line2}` : ''}`,
    CONFIRMATION_TEXTS[locale].recipient(address.name),
    ...(customer.phone ? [customer.phone] : []),
  ];
}
