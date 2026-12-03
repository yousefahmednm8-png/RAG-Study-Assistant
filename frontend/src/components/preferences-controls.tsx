"use client";

import { LanguagesIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { usePrefs, type Theme } from "@/components/preferences-provider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { t, type Lang } from "@/lib/i18n";

const themeIcon: Record<Theme, typeof SunIcon> = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
};

export function PreferencesControls() {
  const { theme, lang, setTheme, setLang } = usePrefs();
  const ThemeIcon = themeIcon[theme];
  const themeLabel = t(lang, theme);
  const languageLabel = lang === "ar" ? "العربية" : "English";

  return (
    <TooltipProvider delay={400}>
      <div className="flex items-center gap-1">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      className="size-11 text-muted-foreground hover:text-foreground"
                      aria-label={`${t(lang, "theme")}: ${themeLabel}`}
                    />
                  }
                />
              }
            >
              <ThemeIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>{t(lang, "theme")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => setTheme(value as Theme)}
            >
              <DropdownMenuLabel>{t(lang, "theme")}</DropdownMenuLabel>
              <DropdownMenuRadioItem value="light">
                <SunIcon aria-hidden="true" />
                {t(lang, "light")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <MoonIcon aria-hidden="true" />
                {t(lang, "dark")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">
                <MonitorIcon aria-hidden="true" />
                {t(lang, "system")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      className="size-11 text-muted-foreground hover:text-foreground"
                      aria-label={`${t(lang, "language")}: ${languageLabel}`}
                    />
                  }
                />
              }
            >
              <LanguagesIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>{t(lang, "language")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuRadioGroup
              value={lang}
              onValueChange={(value) => setLang(value as Lang)}
            >
              <DropdownMenuLabel>{t(lang, "language")}</DropdownMenuLabel>
              <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="ar">العربية</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </TooltipProvider>
  );
}
