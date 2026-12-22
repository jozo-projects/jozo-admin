import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { bookingAssistantApis, type AssistantConfig, type AssistantFaq } from "@/apis/booking-assistant.apis";
import { Page, PageHeader } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type FaqDraft = Omit<AssistantFaq, "keywords"> & { keywordText: string };
type Draft = { enabled: boolean; faqs: FaqDraft[] };
const MAX_FAQS = 30;
const MAX_KEYWORDS = 10;
const MAX_QUESTION = 180;
const MAX_KEYWORD = 80;
const MAX_ANSWER = 700;
const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const count = new Intl.NumberFormat("vi-VN");
const estimate = (microUsd: number) => money.format(microUsd * 26_000 / 1_000_000);
const normalizeFaqText = (value: string) =>
  value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
const toDraft = (config: AssistantConfig): Draft => ({
  enabled: config.enabled,
  faqs: config.faqs.map(({ keywords, ...faq }) => ({ ...faq, keywordText: keywords.join(", ") })),
});
const toConfig = (draft: Draft): AssistantConfig => ({
  enabled: draft.enabled,
  faqs: draft.faqs.map(({ keywordText, ...faq }) => ({
    ...faq,
    question: faq.question.trim(),
    answer: faq.answer.trim(),
    keywords: [...new Set(keywordText.split(",").map(keyword => keyword.trim()).filter(Boolean))],
  })),
});

export default function BookingAssistantPage() {
  const query = useQuery({
    queryKey: ["booking-assistant", "admin"],
    queryFn: bookingAssistantApis.getDashboard,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = useState<Draft>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const savingRef = useRef(false);
  const current = draft ?? (query.data && toDraft(query.data.config));

  const change = (value: Draft) => {
    setDraft(value);
    setNotice("");
    setError("");
  };
  const save = async () => {
    if (!draft || savingRef.current || !query.data) return;
    const config = toConfig(draft);
    if (config.faqs.some(faq => !normalizeFaqText(faq.question) || !faq.answer || faq.keywords.length > MAX_KEYWORDS || faq.keywords.some(keyword => keyword.length > MAX_KEYWORD || normalizeFaqText(keyword).length < 2))) {
      setError("Mỗi mục cần câu hỏi và câu trả lời. Tối đa 10 từ khóa, mỗi từ khóa từ 2 đến 80 ký tự và không chỉ có dấu câu.");
      return;
    }
    // The server environment flag remains authoritative; only block a new enable.
    if (!query.data.environmentEnabled && config.enabled && !query.data.config.enabled) {
      setError("Máy chủ chưa cho phép bật trợ lý.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await bookingAssistantApis.updateConfig(config);
      setDraft(undefined);
      setNotice("Đã lưu cài đặt trợ lý.");
      await query.refetch();
    } catch {
      setError("Chưa xác nhận được cài đặt đã lưu. Kiểm tra lại trước khi thử lại.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const { stats, environmentEnabled } = query.data ?? {};
  return (
    <Page>
      <PageHeader title="Trợ lý Jozo" icon={Sparkles} description="Quản lý trạng thái, theo dõi sử dụng và soạn câu trả lời cho khách." />
      {query.isPending && <p role="status">Đang tải cài đặt trợ lý…</p>}
      {query.isError && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-destructive">Không tải được thông tin trợ lý.</p>
          <Button variant="outline" disabled={saving || query.isFetching} onClick={() => void query.refetch()}>Thử tải lại</Button>
        </div>
      )}
      {current && stats && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Trạng thái và sử dụng</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label htmlFor="assistant-enabled" className="font-medium">Cho phép trợ lý trả lời khi máy chủ đã bật</label>
                  <p className="text-sm text-muted-foreground">{environmentEnabled
                    ? (query.data?.config.enabled ? "Trợ lý đang hoạt động." : "Trợ lý đang tắt theo cài đặt đã lưu.")
                    : "Trợ lý đang tắt ở máy chủ. Cài đặt đã lưu không thể bật tính năng."}</p>
                </div>
                <Switch id="assistant-enabled" checked={current.enabled} disabled={saving || (!environmentEnabled && !query.data?.config.enabled)} onCheckedChange={enabled => change({ ...current, enabled })} />
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-muted-foreground">Tin nhắn hôm nay / tháng</dt><dd className="font-medium">{count.format(stats.todayMessages)} / {count.format(stats.monthMessages)}</dd></div>
                <div><dt className="text-muted-foreground">Đặt phòng thành công hôm nay / tháng</dt><dd className="font-medium">{count.format(stats.todayBookings)} / {count.format(stats.monthBookings)}</dd></div>
                <div><dt className="text-muted-foreground">Lượt gọi AI tháng này</dt><dd className="font-medium">{count.format(stats.monthAiCalls)}</dd></div>
                <div><dt className="text-muted-foreground">Ngân sách đã tính / giới hạn tháng (ước tính)</dt><dd className="font-medium">{estimate(stats.spentMicroUsd)} / {estimate(stats.budgetMicroUsd)}</dd></div>
                <div><dt className="text-muted-foreground">Giới hạn mỗi phiên / ngày</dt><dd className="font-medium">{count.format(stats.limitPerDay)} tin nhắn</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">Số tiền gồm phần tạm giữ cho lần gọi chưa rõ kết quả, không phải hóa đơn. Tạm tính 26.000 ₫/USD.</p>
              <Button size="sm" variant="outline" disabled={saving || query.isFetching} onClick={() => void query.refetch()}>Tải lại số liệu</Button>
            </CardContent>
          </Card>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
            <Card>
              <CardHeader><CardTitle>Câu hỏi và câu trả lời</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">Trợ lý dùng câu đã soạn khi khách hỏi đúng câu hoặc từ khóa phù hợp, không cần gọi AI. Không nhập thông tin khách hoặc dữ liệu nội bộ.</p>
                {current.faqs.length === 0 && <p className="text-sm text-muted-foreground">Chưa có câu trả lời nào.</p>}
                {current.faqs.map((faq, index) => {
                  const update = (patch: Partial<FaqDraft>) => change({
                    ...current, faqs: current.faqs.map(item => item.id === faq.id ? { ...item, ...patch } : item),
                  });
                  return (
                    <fieldset key={faq.id} disabled={saving} className="space-y-3 rounded-lg border p-3">
                      <legend className="px-1 text-sm font-medium">Mục {index + 1}</legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-sm"><span>Câu hỏi</span><Input required maxLength={MAX_QUESTION} value={faq.question} onChange={e => update({ question: e.target.value })} /></label>
                        <label className="space-y-1 text-sm"><span>Từ khóa, cách nhau bằng dấu phẩy</span><Input maxLength={MAX_KEYWORDS * (MAX_KEYWORD + 2)} value={faq.keywordText} onChange={e => update({ keywordText: e.target.value })} /></label>
                      </div>
                      <label className="block space-y-1 text-sm"><span>Câu trả lời hiển thị cho khách</span><Textarea required maxLength={MAX_ANSWER} rows={2} value={faq.answer} onChange={e => update({ answer: e.target.value })} /></label>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-sm"><Switch checked={faq.enabled} onCheckedChange={enabled => update({ enabled })} /> Sử dụng mục này</label>
                        <Button type="button" size="sm" variant="outline" onClick={() => change({ ...current, faqs: current.faqs.filter(item => item.id !== faq.id) })}>Xóa mục {index + 1}</Button>
                      </div>
                    </fieldset>
                  );
                })}
                <Button type="button" variant="outline" disabled={saving || current.faqs.length >= MAX_FAQS} onClick={() => change({ ...current, faqs: [...current.faqs, { id: crypto.randomUUID(), question: "", keywordText: "", answer: "", enabled: true }] })}>Thêm câu trả lời ({current.faqs.length}/{MAX_FAQS})</Button>
              </CardContent>
            </Card>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving || !draft || query.isError}>{saving ? "Đang lưu…" : "Lưu thay đổi"}</Button>
              {draft && <Button type="button" variant="outline" disabled={saving} onClick={() => { setDraft(undefined); setError(""); }}>Bỏ thay đổi</Button>}
              {notice && <p role="status" className="text-sm">{notice}</p>}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </div>
          </form>
        </>
      )}
    </Page>
  );
}
