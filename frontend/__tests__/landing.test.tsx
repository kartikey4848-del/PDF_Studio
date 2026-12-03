import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import LandingPage from "@/app/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

describe("LandingPage", () => {
  it("renders PDF Studio headline and primary CTA", () => {
    render(<LandingPage />);
    expect(
      screen.getByText(/Edit existing PDFs without breaking your layout/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Upload PDF Free/i)).toBeInTheDocument();
  });
});
