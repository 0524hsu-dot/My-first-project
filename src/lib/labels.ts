export const STATUS: [string, string][] = [
  ['not_contacted', '尚未聯繫'], ['asked', '已詢問・待回覆'], ['willing', '願意合作'], ['need_info', '待補資料'],
  ['date_negotiating', '日期協調中'], ['date_tentative', '日期暫定'], ['confirmed', '已確認'], ['declined', '不合作'],
]
const extra: [string, string][] = [['waiting', '等待中'], ['info_provided', '已補資料'], ['cancelled', '已取消']]
export const STATUS_LABEL: Record<string, string> = Object.fromEntries([...STATUS, ...extra])
export const WAIT_LABEL: Record<string, string> = { me: '待我處理', company: '待企業回覆', school: '待校方回覆', none: '無' }
export const BUS: [string, string][] = [['not_yet', '尚未向車行訂車'], ['asking', '洽詢中'], ['booked', '已向車行訂車']]
export const BUS_LABEL: Record<string, string> = Object.fromEntries(BUS)
export const DAY_STATUS_LABEL: Record<string, string> = {
  draft: '草稿', negotiating: '接洽中', date_tentative: '日期暫定', confirmed: '正式確認', preparing: '行前準備',
  executed: '已執行', awaiting_results: '待成果', closed: '已結案', cancelled: '已取消',
}
/** 與資料庫 set_visit_day_status() 的允許轉換一致；confirmed 由 confirm_visit_day() 處理 */
export const NEXT_STEPS: Record<string, string[]> = {
  draft: ['negotiating', 'cancelled'], negotiating: ['date_tentative', 'cancelled'],
  date_tentative: ['negotiating', 'cancelled'], confirmed: ['preparing', 'date_tentative', 'cancelled'],
  preparing: ['executed', 'cancelled'], executed: ['awaiting_results'], awaiting_results: ['closed'], cancelled: ['negotiating'], closed: [],
}
export const STEP_BUTTON: Record<string, string> = {
  negotiating: '回到接洽中', date_tentative: '設為日期暫定', preparing: '進入行前準備', executed: '標記已執行',
  awaiting_results: '進入待成果', closed: '結案', cancelled: '取消參訪日',
}
export const LUNCH_MODE: [string, string][] = [['none', '未規劃'], ['box', '訂便當・現場用餐'], ['restaurant', '餐廳用餐'], ['host', '企業提供'], ['self', '自理']]
export const LUNCH_MODE_LABEL: Record<string, string> = Object.fromEntries(LUNCH_MODE)
export const LUNCH_STATUS: [string, string][] = [['todo', '未安排'], ['asking', '洽詢中'], ['ordered', '已訂／已確認']]
export const LUNCH_STATUS_LABEL: Record<string, string> = Object.fromEntries(LUNCH_STATUS)
export const ROLES = ['長官', '貴賓', '企業代表', '學校代表', '工作人員']
export const ATTEND: [string, string][] = [['invited', '邀請中'], ['confirmed', '已確認'], ['declined', '不克出席']]
export const ATTEND_LABEL: Record<string, string> = Object.fromEntries(ATTEND)
export const SCHOOL_LEVELS = ['大學', '科技大學', '專科', '高中', '高職', '完全中學', '綜合高中', '其他']
export const CHANNELS = ['電話', 'Email', 'LINE', '面談', '表單回覆', '其他']
export const CLOSE_REASONS = ['企業不合作', '學校不合作', '日期無法配合', '改由其他場次處理', '其他']
