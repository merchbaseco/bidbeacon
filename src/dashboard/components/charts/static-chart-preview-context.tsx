"use client";

import { createContext, type ReactNode, useContext } from "react";

const StaticChartPreviewContext = createContext(false);

export function useStaticChartPreview() {
  return useContext(StaticChartPreviewContext);
}
