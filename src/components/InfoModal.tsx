import { CheckCircle2, X } from "lucide-react";
import { useState } from "react";
import { INFO_PAGES } from "../data/content";
import type { InfoPageId } from "../types";

interface InfoModalProps {
  pageId: InfoPageId | null;
  onClose: () => void;
}

export function InfoModal({ pageId, onClose }: InfoModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (!pageId) return null;
  const page = INFO_PAGES[pageId];

  const handleClose = () => {
    setError("");
    setSubmitted(false);
    onClose();
  };

  const handleContactSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (name.trim().length < 2) {
      setError("Please enter your name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (message.trim().length < 10) {
      setError("Please enter a brief message (at least 10 characters).");
      return;
    }
    setSubmitted(true);
    setName("");
    setEmail("");
    setMessage("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C221A]/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="info-modal-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-[620px] max-h-[85vh] overflow-y-auto rounded-2xl bg-[#FAF8F4] border border-[#E0DAD0] p-7 sm:p-9"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E0DAD0] pb-5">
          <div>
            <h2
              id="info-modal-title"
              className="font-serif text-[32px] font-semibold leading-tight text-[#163C2E]"
            >
              {page.title}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[#5B6963]">
              {page.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close dialog"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E0DAD0] text-[#384540] hover:bg-[#F2EEE6] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 space-y-6">
          {page.sections.map((section) => (
            <div key={section.heading}>
              <h3 className="font-serif text-[21px] font-semibold text-[#1B2421]">
                {section.heading}
              </h3>
              <p className="mt-2 text-[15px] leading-[1.68] text-[#384540]">
                {section.body}
              </p>
            </div>
          ))}

          {pageId === "contact" && (
            <div className="pt-2 border-t border-[#E0DAD0]">
              {submitted ? (
                <div className="mt-4 flex items-start gap-3 rounded-xl bg-[#F3F7F5] border border-[#D4E2DA] p-5 text-[#163C2E]">
                  <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[15px] font-semibold">Message recorded</p>
                    <p className="mt-1 text-[14px] text-[#384540]">
                      Thank you for reaching out. Your note has been captured locally in this preview session. For live institutional claims, please contact the respective financial institution directly.
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="block text-[13px] font-medium text-[#1B2421] mb-1.5"
                    >
                      Your Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Full name"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2.5 text-[15px] text-[#1B2421] focus:border-[#163C2E] focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="block text-[13px] font-medium text-[#1B2421] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2.5 text-[15px] text-[#1B2421] focus:border-[#163C2E] focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-message"
                      className="block text-[13px] font-medium text-[#1B2421] mb-1.5"
                    >
                      How can we help?
                    </label>
                    <textarea
                      id="contact-message"
                      rows={4}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Share your question without including passwords or account numbers."
                      className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2.5 text-[15px] text-[#1B2421] focus:border-[#163C2E] focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>
                  {error && (
                    <p className="text-[13px] font-medium text-[#8B2E2E]">{error}</p>
                  )}
                  <button
                    type="submit"
                    className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors cursor-pointer"
                  >
                    Send Message
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="mt-8 flex justify-end border-t border-[#E0DAD0] pt-5">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-[#D6CFC2] bg-white px-5 py-2 text-[14px] font-medium text-[#1F2A26] hover:bg-[#F2EEE6] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
