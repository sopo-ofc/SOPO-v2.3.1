import {
  ActionIcon,
  Alert,
  Anchor,
  AppShell,
  Avatar,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Modal,
  NumberInput,
  Pagination,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import { Fragment, useCallback, useEffect, useState } from "react";

import { LANGUAGES, useI18n } from "./i18n.jsx";

const rankColors = {
  AMATEUR: "gray",
  ACADEMY: "blue",
  SEMI_PRO: "teal",
  PROFESSIONAL: "violet",
  STAR: "orange",
  HIGH_PERFORMANCE: "yellow",
};
const SLOT_ORDER = ["A1", "A2", "AF", "B1", "B2", "BF", "GF"];
/** Slot de uma rodada de liga: RxxMy (rodada e número do jogo). */
const LEAGUE_SLOT = /^R(\d+)M(\d+)$/;

/**
 * Confronto a que um jogo pertence (2.0.0): no mata-mata de ida e volta a volta carrega o sufixo "V",
 * então "AFV" e "AF" são o mesmo confronto. Slots de liga e de jogo único devolvem a si mesmos.
 */
function tieOf(slot) {
  return slot.endsWith("V") ? slot.slice(0, -1) : slot;
}

/** Ordem de exibição: a chave segue o plano (ida antes da volta); a liga segue rodada e jogo. */
function slotSortKey(slot) {
  const league = LEAGUE_SLOT.exec(slot);
  if (league) return [1, Number(league[1]), Number(league[2])];
  const tie = tieOf(slot);
  const index = SLOT_ORDER.indexOf(tie);
  return [0, index < 0 ? 99 : index, slot === tie ? 0 : 1];
}

function bySlotOrder(a, b) {
  const left = slotSortKey(a.slot);
  const right = slotSortKey(b.slot);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** Rótulo de um jogo, cobrindo liga (Rodada N — Jogo M), ida e volta, e jogo único legado. */
function useSlotLabel() {
  const { t } = useI18n();
  return (slot) => {
    const league = LEAGUE_SLOT.exec(slot);
    if (league) return `${t("champ.round")} ${Number(league[1])} — ${Number(league[2])}`;
    const tie = tieOf(slot);
    const base = t(`slot.${tie}`);
    return slot === tie ? base : `${base} · ${t("champ.leg2")}`;
  };
}

/**
 * Agrupa os jogos de um mata-mata de ida e volta por confronto, com o agregado já somado. Empate no
 * agregado é decidido pelo 2º jogo (sem gols fora) — a mesma regra do servidor, só para exibir.
 */
function groupTies(matches) {
  const bySlot = new Map(matches.map((match) => [match.slot, match]));
  const ties = [];
  for (const tie of SLOT_ORDER) {
    const firstLeg = bySlot.get(tie);
    const secondLeg = bySlot.get(`${tie}V`);
    if (!firstLeg && !secondLeg) continue;
    let outcome = null;
    if (firstLeg?.winnerClub && secondLeg?.winnerClub) {
      const home = firstLeg.homeClub?.id;
      const away = firstLeg.awayClub?.id;
      const goalsFor = (leg, clubId) =>
        leg.homeClub?.id === clubId
          ? (leg.homeScore ?? 0)
          : leg.awayClub?.id === clubId
            ? (leg.awayScore ?? 0)
            : 0;
      const scored = [firstLeg, secondLeg].every(
        (leg) => leg.homeScore != null && leg.awayScore != null,
      );
      if (scored && home && away) {
        const homeAggregate = goalsFor(firstLeg, home) + goalsFor(secondLeg, home);
        const awayAggregate = goalsFor(firstLeg, away) + goalsFor(secondLeg, away);
        outcome =
          homeAggregate === awayAggregate
            ? { winner: secondLeg.winnerClub, homeAggregate, awayAggregate, tiebreak: "SECOND_LEG" }
            : {
                winner: homeAggregate > awayAggregate ? firstLeg.homeClub : firstLeg.awayClub,
                homeAggregate,
                awayAggregate,
                tiebreak: "AGGREGATE",
              };
      } else {
        // Algum jogo foi W.O. (vencedor sem placar): quem ganhou os dois avança; 1 a 1, o 2º jogo decide.
        const sameWinner = firstLeg.winnerClub?.id === secondLeg.winnerClub?.id;
        outcome = {
          winner: sameWinner ? firstLeg.winnerClub : secondLeg.winnerClub,
          homeAggregate: null,
          awayAggregate: null,
          tiebreak: sameWinner ? "WALKOVER_LEGS" : "SECOND_LEG",
        };
      }
    }
    ties.push({ tie, firstLeg, secondLeg, outcome });
  }
  return ties;
}
/** Rótulo do idioma DO CAMPEONATO (EN/ES_BR) — é o idioma daquela competição, não o idioma do site. */
const LANGUAGE_LABELS = { EN: "🇺🇸 English", ES_BR: "🇧🇷🇪🇸 ES - BR", EU: "🇪🇺 EU" };

async function getJson(url) {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    // Só declara JSON quando há corpo. Ações sem corpo (cancelar, sortear chave, publicar, abrir
    // check-in, gerar sala, logout) não podem mandar "Content-Type: application/json" com corpo
    // vazio — o Fastify recusa com "Body cannot be empty when content-type is set to application/json".
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}

/** Converte "AAAA-MM-DD HH:MM" (Horário de Brasília) num ISO com offset −03:00. */
function brasiliaToIso(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00-03:00`;
}

/** Formata uma data no fuso de Brasília usando o idioma atual do site. */
function formatBrasilia(value, lang) {
  return new Date(value).toLocaleString(lang === "pt" ? "pt-BR" : lang, {
    timeZone: "America/Sao_Paulo",
  });
}

function useAuth() {
  const [me, setMe] = useState({
    loading: true,
    authenticated: false,
    isOrganizer: false,
    isAdmin: false,
    user: null,
  });
  const refresh = useCallback(() => {
    getJson("/api/auth/me")
      .then((data) => setMe({ loading: false, ...data }))
      .catch(() => setMe({ loading: false, authenticated: false, isOrganizer: false, isAdmin: false, user: null }));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { me, refresh };
}

function LanguageSelect() {
  const { lang, setLang, t } = useI18n();
  return (
    <Select
      aria-label={t("header.language")}
      value={lang}
      onChange={(value) => value && setLang(value)}
      data={LANGUAGES.map((language) => ({
        value: language.code,
        label: `${language.flag} ${language.label}`,
      }))}
      size="xs"
      w={150}
      allowDeselect={false}
      checkIconPosition="right"
      comboboxProps={{ withinPortal: true }}
    />
  );
}

// Ícones de marca (SVG próprio, sem dependência externa) para o rodapé.
function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <path d="M20 4.4A18 18 0 0 0 15.6 3l-.3.5c1.5.4 2.2.9 3 .9a12 12 0 0 0-9.3 0c.9 0 1.6-.5 3-.9L11.9 3A18 18 0 0 0 7.5 4.4C4.9 8 4.2 11.7 4.5 15.3A16 16 0 0 0 8.6 17l.7-1a9 9 0 0 1-1.6-.8l.4-.3a11 11 0 0 0 9.4 0l.4.3c-.5.3-1 .6-1.6.8l.7 1a16 16 0 0 0 4-1.7c.4-4.2-.6-7.9-3-11.2ZM9.7 13.1c-.7 0-1.3-.7-1.3-1.5s.6-1.5 1.3-1.5 1.3.7 1.3 1.5-.6 1.5-1.3 1.5Zm4.6 0c-.7 0-1.3-.7-1.3-1.5s.6-1.5 1.3-1.5 1.3.7 1.3 1.5-.6 1.5-1.3 1.5Z" />
    </svg>
  );
}

function SteamIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-9.9 8.8l5.3 2.2a2.8 2.8 0 0 1 1.6-.5h.2l2.4-3.4v-.1a3.8 3.8 0 1 1 3.8 3.8h-.1l-3.4 2.5a2.8 2.8 0 0 1-5.6.6l-3.8-1.6A10 10 0 1 0 12 2ZM8.3 15.2l-1.2-.5a2.1 2.1 0 0 0 3.9-.8 2.1 2.1 0 0 0-2.7-2l1.3.6a1.5 1.5 0 0 1-1.3 2.7Zm7.2-4.2a2.5 2.5 0 1 1 2.5-2.5 2.5 2.5 0 0 1-2.5 2.5Zm0-4a1.5 1.5 0 1 0 1.5 1.5 1.5 1.5 0 0 0-1.5-1.5Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

// Alternância de tema claro/escuro. O Mantine guarda a escolha no navegador, então persiste no F5.
function ThemeToggle() {
  const { t } = useI18n();
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const dark = colorScheme === "dark";
  return (
    <ActionIcon
      onClick={() => setColorScheme(dark ? "light" : "dark")}
      variant="light"
      color="gold"
      size="lg"
      radius="xl"
      aria-label={t("header.theme")}
      title={t("header.theme")}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </ActionIcon>
  );
}

// Item 7/15/20: página inicial. Hero com a arte de comemoração (imagem 3), lema, convite ao Discord
// e cards que apresentam e levam a cada seção do site.
// Consentimento de convite para criar clube, direto no site: se o usuário logado tiver convites
// pendentes, aparece este aviso no início com Aceitar/Recusar (mesmo back-end do Discord). Não aparece
// quando não há convites — nem para quem não está logado, pois a rota exige sessão.
function ClubInvitationsNotification() {
  const [invitations, setInvitations] = useState([]);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    getJson("/api/club-invitations")
      .then((r) => setInvitations(r.invitations ?? []))
      .catch(() => setInvitations([]));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const respond = async (requestId, accepted) => {
    setBusy(requestId);
    setError(null);
    try {
      await postJson(`/api/club-invitations/${requestId}/${accepted ? "accept" : "decline"}`, {});
    } catch (e) {
      setError(e?.message ?? "Não foi possível responder.");
    } finally {
      setBusy(null);
      load();
    }
  };

  if (invitations.length === 0) return null;
  return (
    <Alert color="gold" variant="light" title="Convites para criar clube">
      {error ? (
        <Text c="red" size="sm" mb="xs">
          {error}
        </Text>
      ) : null}
      <Stack gap="sm">
        {invitations.map((inv) => (
          <Group key={inv.requestId} justify="space-between" wrap="wrap" gap="sm">
            <div>
              <Group gap="xs">
                {inv.colorHex ? (
                  <Box w={14} h={14} style={{ borderRadius: 4, background: inv.colorHex }} />
                ) : null}
                <Text fw={700}>{inv.clubName}</Text>
                <Badge size="sm" variant="light" color="gray">
                  {inv.acceptedCount}/{inv.totalCount} aceitaram
                </Badge>
              </Group>
              <Text size="sm" c="dimmed">
                Convite de {inv.founderName}
                {inv.asDirector ? " · você entraria como diretor" : ""}
              </Text>
            </div>
            <Group gap="xs">
              <Button
                size="xs"
                loading={busy === inv.requestId}
                onClick={() => respond(inv.requestId, true)}
              >
                Aceitar
              </Button>
              <Button
                size="xs"
                variant="light"
                color="red"
                loading={busy === inv.requestId}
                onClick={() => respond(inv.requestId, false)}
              >
                Recusar
              </Button>
            </Group>
          </Group>
        ))}
      </Stack>
    </Alert>
  );
}

// Painel de avisos da página inicial: último resultado de campeonato, líder da classificação, próximos
// jogos e clube em destaque (aproveitamento). Puxa tudo de /api/home/highlights e atualiza a cada 2 min.
// Some por inteiro se não houver nada a mostrar.
function NoticesPanel() {
  const [data, setData] = useState(null);
  const load = useCallback(() => {
    getJson("/api/home/highlights")
      .then((r) => setData(r))
      .catch(() => setData(null));
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 120_000);
    return () => clearInterval(id);
  }, [load]);

  if (!data) return null;
  const { lastResult, leader, upcoming, featuredClub } = data;
  const hasUpcoming = Array.isArray(upcoming) && upcoming.length > 0;
  if (!lastResult && !leader && !hasUpcoming && !featuredClub) return null;

  const fmtDate = (iso) => {
    try {
      return new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };
  const timeAgo = (iso) => {
    const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 1) return "agora";
    if (mins < 60) return `há ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `há ${hours}h`;
    return `há ${Math.floor(hours / 24)}d`;
  };
  const label = (text) => (
    <Text size="xs" tt="uppercase" c="dimmed" fw={700} style={{ letterSpacing: "0.05em" }}>
      {text}
    </Text>
  );
  const divider = { borderTop: "1px solid var(--mantine-color-default-border)", paddingTop: 12, marginTop: 12 };
  let shownBefore = false;
  const sectionStyle = () => {
    const style = shownBefore ? divider : undefined;
    shownBefore = true;
    return style;
  };

  return (
    <Card withBorder padding="lg" radius="lg">
      <Group gap={6} mb="sm">
        <Text fw={800} size="lg">
          📣 Avisos
        </Text>
      </Group>
      <Stack gap={0}>
        {lastResult ? (
          <div style={sectionStyle()}>
            {label(
              `Último resultado${lastResult.championshipName ? ` · ${lastResult.championshipName}` : ""}${
                lastResult.decidedAt ? ` · ${timeAgo(lastResult.decidedAt)}` : ""
              }`,
            )}
            <Group gap="sm" mt={6} wrap="nowrap">
              <ClubCrest crestUrl={lastResult.homeClub?.crestUrl} name={lastResult.homeClub?.name} size={26} />
              <Text fw={600} lineClamp={1}>
                {lastResult.homeClub?.name ?? "—"}
              </Text>
              <Badge size="lg" variant="filled" color="dark">
                {lastResult.homeScore ?? 0} × {lastResult.awayScore ?? 0}
              </Badge>
              <Text fw={600} lineClamp={1}>
                {lastResult.awayClub?.name ?? "—"}
              </Text>
              <ClubCrest crestUrl={lastResult.awayClub?.crestUrl} name={lastResult.awayClub?.name} size={26} />
            </Group>
          </div>
        ) : null}
        {leader ? (
          <div style={sectionStyle()}>
            {label(`Líder${leader.championshipName ? ` · ${leader.championshipName}` : ""}`)}
            <Group gap="sm" mt={6}>
              <ClubCrest crestUrl={leader.club?.crestUrl} name={leader.club?.name} size={26} />
              <Text fw={700}>{leader.club?.name ?? "—"}</Text>
              <Badge color="yellow" variant="light">
                {leader.points} pts
              </Badge>
              <Text size="sm" c="dimmed">
                {leader.wins}V {leader.losses}D · {leader.played} jogos
              </Text>
            </Group>
          </div>
        ) : null}
        {hasUpcoming ? (
          <div style={sectionStyle()}>
            {label("Próximos jogos")}
            <Stack gap={6} mt={6}>
              {upcoming.map((m) => (
                <Group
                  key={`${m.homeClub?.name}-${m.awayClub?.name}-${m.scheduledAt}`}
                  gap="xs"
                  justify="space-between"
                  wrap="wrap"
                >
                  <Group gap={6}>
                    <ClubCrest crestUrl={m.homeClub?.crestUrl} name={m.homeClub?.name} size={20} />
                    <Text size="sm" fw={500}>
                      {m.homeClub?.name ?? "A definir"}
                    </Text>
                    <Text size="sm" c="dimmed">
                      ×
                    </Text>
                    <Text size="sm" fw={500}>
                      {m.awayClub?.name ?? "A definir"}
                    </Text>
                    <ClubCrest crestUrl={m.awayClub?.crestUrl} name={m.awayClub?.name} size={20} />
                  </Group>
                  <Badge size="sm" variant="outline" color="gray">
                    {fmtDate(m.scheduledAt)}
                  </Badge>
                </Group>
              ))}
            </Stack>
          </div>
        ) : null}
        {featuredClub ? (
          <div style={sectionStyle()}>
            {label("Clube em destaque")}
            <Group gap="sm" mt={6}>
              <ClubCrest crestUrl={featuredClub.crestUrl} name={featuredClub.name} size={26} />
              <Text fw={700}>{featuredClub.name}</Text>
              <Badge color="teal" variant="light">
                {featuredClub.winRate.toFixed(0)}% aproveitamento
              </Badge>
              <Text size="sm" c="dimmed">
                {featuredClub.wins}V {featuredClub.losses}D
                {featuredClub.championshipTitles > 0
                  ? ` · ${featuredClub.championshipTitles} título${featuredClub.championshipTitles > 1 ? "s" : ""}`
                  : ""}
              </Text>
            </Group>
          </div>
        ) : null}
      </Stack>
    </Card>
  );
}

// Partidas ao vivo no "menu iniciar": lista só-leitura das filas que estão iniciando e das partidas
// em andamento, para todos verem (rota pública, com polling a cada 10s). Só aparece quando há partidas.
function LiveMatchesSection() {
  const { t } = useI18n();
  const [queues, setQueues] = useState([]);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    const controller = new AbortController();
    const load = (signal) =>
      fetch("/api/matches/open", { credentials: "include", signal })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error("indisponível"))))
        .then((data) => {
          setQueues(data.matches ?? []);
          setStatus("ready");
        })
        .catch((caught) => {
          if (caught instanceof Error && caught.name !== "AbortError") setStatus("error");
        });
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), 10000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);

  // Enquanto carrega ou quando não há nenhuma partida, a seção não aparece (não polui o início).
  if (queues.length === 0) return null;

  const inProgressStates = new Set(["IN_PROGRESS", "VOTING", "UNDER_REVIEW"]);
  return (
    <div>
      <Group justify="space-between" mb="md">
        <Text fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: "0.06em" }}>
          {t("home.liveMatches")}
        </Text>
        <Badge color="red" variant="light">
          {queues.length}
        </Badge>
      </Group>
      <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="md">
        {queues.map((queue) => {
          const live = inProgressStates.has(queue.state);
          return (
            <Card key={queue.forumThreadId} withBorder padding="md" radius="lg">
              <Group justify="space-between" mb="xs">
                <Text fw={700}>{`#${queue.queueNumber} · ${queue.teamSize}v${queue.teamSize}`}</Text>
                <Badge color={live ? "red" : "gold"} variant={live ? "filled" : "light"}>
                  {live ? t("home.inProgress") : t("home.starting")}
                </Badge>
              </Group>
              <Group gap="xs">
                <Badge variant="light" color="gray">
                  {queue.mode}
                </Badge>
                <Text size="sm" c="dimmed">
                  {queue.members?.length ?? 0} {t("home.players")}
                </Text>
              </Group>
            </Card>
          );
        })}
      </SimpleGrid>
    </div>
  );
}

function HomeTab({ onNavigate }) {
  const { t } = useI18n();
  const features = [
    { tab: "players", label: t("tab.players") },
    { tab: "clubs", label: t("tab.clubs") },
    { tab: "matches", label: t("tab.matches") },
    { tab: "championships", label: t("tab.championships") },
  ];
  return (
    <Stack gap="xl">
      <Box className="home-hero">
        <div className="home-hero__inner">
          <Badge variant="filled" color="gold" mb="md" size="lg">
            STRIKERS CLUB — [COMPETITIVE]
          </Badge>
          <Title className="home-hero__title" order={1} c="white">
            FOCUS. <span style={{ color: "var(--sopo-gold)" }}>PASSION.</span> VICTORY.
          </Title>
          <Text size="lg" maw={620} mt="md" c="gray.3">
            {t("home.subtitle")}
          </Text>
          <Group mt="xl" gap="md">
            <Button
              component="a"
              href="https://discord.gg/ShjDNmpn7"
              target="_blank"
              rel="noopener noreferrer"
              color="gold"
              size="md"
            >
              {t("home.join")}
            </Button>
            <Button variant="light" color="gray" size="md" onClick={() => onNavigate?.("clubs")}>
              {t("tab.clubs")}
            </Button>
          </Group>
        </div>
      </Box>

      <ClubInvitationsNotification />

      <NoticesPanel />

      <LiveMatchesSection />

      <div>
        <Text fw={700} tt="uppercase" c="dimmed" mb="md" style={{ letterSpacing: "0.06em" }}>
          {t("home.explore")}
        </Text>
        <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} spacing="md">
          {features.map((feature) => (
            <Card
              key={feature.tab}
              padding="lg"
              onClick={() => onNavigate?.(feature.tab)}
              style={{ cursor: "pointer" }}
            >
              <Title order={3} size="h4">
                {feature.label}
              </Title>
              <Text c="gold.4" mt="sm" fw={700}>
                →
              </Text>
            </Card>
          ))}
        </SimpleGrid>
      </div>
    </Stack>
  );
}

// Item 21: rodapé fixo com "Siga a gente" e os ícones interativos — Discord (nosso servidor) e Steam
// (loja do jogo). Aparece em todas as abas.
function SiteFooter() {
  return (
    <Box component="footer" className="site-footer" mt="xl">
      <Container size="lg">
        <Group justify="center" align="center" gap="md" py="lg">
          <ActionIcon
            component="a"
            href="https://discord.gg/ShjDNmpn7"
            target="_blank"
            rel="noopener noreferrer"
            variant="filled"
            color="gold"
            size="xl"
            radius="xl"
            aria-label="Discord"
          >
            <DiscordIcon />
          </ActionIcon>
          <ActionIcon
            component="a"
            href="https://store.steampowered.com/app/1952920"
            target="_blank"
            rel="noopener noreferrer"
            variant="filled"
            color="gold"
            size="xl"
            radius="xl"
            aria-label="Steam"
          >
            <SteamIcon />
          </ActionIcon>
        </Group>
      </Container>
    </Box>
  );
}

const VALID_TABS = new Set([
  "home",
  "players",
  "clubs",
  "myclub",
  "matches",
  "championships",
  "profile",
]);

export function App() {
  const { t } = useI18n();
  const { me, refresh: refreshMe } = useAuth();
  const [serverStatus, setServerStatus] = useState("loading");
  // Item 22: a aba de perfil saiu da barra e passou a ser aberta pelo ícone de perfil no topo direito.
  // Controlar a aba ativa aqui permite o ícone abrir o perfil (e prepara a persistência do item 21).
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = localStorage.getItem("sopo.activeTab");
      return saved && VALID_TABS.has(saved) ? saved : "home";
    } catch {
      return "home";
    }
  });
  // Item 21: guarda a aba atual no navegador para que atualizar a página (F5) mantenha a pessoa onde
  // estava, em vez de voltar sempre para "Jogadores".
  useEffect(() => {
    try {
      localStorage.setItem("sopo.activeTab", activeTab);
    } catch {
      // Navegador sem storage (aba privada etc.): apenas não persiste, sem quebrar nada.
    }
  }, [activeTab]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("offline");
        return response.json();
      })
      .then(() => setServerStatus("ready"))
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError") setServerStatus("offline");
      });
    return () => controller.abort();
  }, []);

  const statusLabel = t(`status.${serverStatus}`);

  return (
    <AppShell header={{ height: 68 }} padding="md">
      <AppShell.Header className="header">
        <Container size="lg" h="100%">
          <Group h="100%" justify="space-between">
            <Group gap="sm">
              <Box>
                <Text fw={900} lh={1.05} style={{ letterSpacing: "0.04em" }}>
                  STRIKERS{" "}
                  <Text span inherit className="brand-accent">
                    CLUB
                  </Text>
                </Text>
                <Text size="xs" c="dimmed">
                  {t("app.subtitle")}
                </Text>
              </Box>
            </Group>
            <Group gap="sm">
              <Badge
                visibleFrom="sm"
                color={
                  serverStatus === "ready" ? "green" : serverStatus === "offline" ? "red" : "gold"
                }
              >
                {statusLabel}
              </Badge>
              <ThemeToggle />
              <LanguageSelect />
              {me?.authenticated && (
                <Avatar
                  component="button"
                  onClick={() => setActiveTab("profile")}
                  radius="xl"
                  color="gold"
                  variant="filled"
                  aria-label={t("tab.profile")}
                  title={t("tab.profile")}
                  style={{ cursor: "pointer", border: "none", padding: 0 }}
                >
                  {me.user?.username?.[0]?.toUpperCase() ?? "?"}
                </Avatar>
              )}
              <AuthButton me={me} refreshMe={refreshMe} />
            </Group>
          </Group>
        </Container>
      </AppShell.Header>

      <AppShell.Main>
        <Container size="lg" py="xl">
          <Tabs
            value={activeTab}
            onChange={(value) => setActiveTab(value ?? "home")}
            keepMounted={false}
          >
            <Tabs.List mb="lg">
              <Tabs.Tab value="home">{t("tab.home")}</Tabs.Tab>
              <Tabs.Tab value="players">{t("tab.players")}</Tabs.Tab>
              <Tabs.Tab value="clubs">{t("tab.clubs")}</Tabs.Tab>
              <Tabs.Tab value="myclub">{t("tab.myclub")}</Tabs.Tab>
              <Tabs.Tab value="matches">{t("tab.matches")}</Tabs.Tab>
              <Tabs.Tab value="championships">{t("tab.championships")}</Tabs.Tab>
              {me.isOrganizer && <Tabs.Tab value="organize">Organize</Tabs.Tab>}
              {me.isAdmin && <Tabs.Tab value="admin">Admin</Tabs.Tab>}
            </Tabs.List>
            <Tabs.Panel value="home">
              <HomeTab onNavigate={setActiveTab} />
            </Tabs.Panel>
            <Tabs.Panel value="players">
              <PlayersTab />
            </Tabs.Panel>
            <Tabs.Panel value="profile">
              <MyProfileTab me={me} />
            </Tabs.Panel>
            <Tabs.Panel value="clubs">
              <ClubsTab />
            </Tabs.Panel>
            <Tabs.Panel value="myclub">
              <MyClubTab me={me} />
            </Tabs.Panel>
            <Tabs.Panel value="matches">
              <MatchesTab me={me} />
            </Tabs.Panel>
            <Tabs.Panel value="championships">
              <ChampionshipsTab me={me} />
            </Tabs.Panel>
            {me.isOrganizer && (
              <Tabs.Panel value="organize">
                <OrganizerPanel onChange={() => {}} />
              </Tabs.Panel>
            )}
            {me.isAdmin && (
              <Tabs.Panel value="admin">
                <AdminTab />
              </Tabs.Panel>
            )}
          </Tabs>
        </Container>
        <SiteFooter />
      </AppShell.Main>
    </AppShell>
  );
}

function AuthButton({ me, refreshMe }) {
  const { t } = useI18n();
  if (me.loading) return <Loader size="xs" />;
  if (!me.authenticated) {
    return (
      <Button
        size="xs"
        variant="light"
        color="indigo"
        onClick={() => {
          window.location.href = "/api/auth/discord/login";
        }}
      >
        {t("auth.login")}
      </Button>
    );
  }
  return (
    <Group gap="xs">
      {me.isOrganizer && (
        <Badge color="gold" variant="filled">
          {t("auth.organizer")}
        </Badge>
      )}
      <Text size="sm" fw={600} visibleFrom="sm">
        {me.user?.username}
      </Text>
      <Button
        size="xs"
        variant="subtle"
        color="gray"
        onClick={async () => {
          await postJson("/api/auth/logout").catch(() => {});
          refreshMe();
        }}
      >
        {t("auth.logout")}
      </Button>
    </Group>
  );
}

// Pódio dos 3 primeiros do Score Mundial (item 13): 1º ao centro e mais alto, 2º à esquerda, 3º à
// direita. Só aparece na 1ª página do ranking. Cada degrau usa a cor do medalhista.
function PlayerPodium({ players }) {
  const { t, dataName } = useI18n();
  const slots = [
    { player: players[1], place: 2, medal: "🥈", height: 96, photo: 96, color: "gray-4" },
    { player: players[0], place: 1, medal: "🥇", height: 132, photo: 132, color: "yellow-5" },
    { player: players[2], place: 3, medal: "🥉", height: 74, photo: 80, color: "orange-5" },
  ];
  return (
    <Card withBorder padding="lg" radius="lg" className="sopo-fade-in">
      <Text fw={700} size="sm" c="dimmed" mb="lg" ta="center">
        {t("players.podium")}
      </Text>
      <Group align="flex-end" justify="center" gap="lg" grow className="podium-grid">
        {slots.map(({ player, place, medal, height, photo, color }) => (
          <Stack
            key={place}
            align="center"
            gap={8}
            className="podium-slot sopo-fade-in-2"
            style={{ opacity: player ? 1 : 0.35 }}
          >
            <Text fz={28} lh={1}>
              {medal}
            </Text>
            <Avatar
              src={player?.discordAvatarUrl ?? null}
              radius="50%"
              size={photo}
              color="gold"
              className="podium-photo"
              style={{ border: `4px solid var(--mantine-color-${color})` }}
            >
              {player?.displayName?.[0]?.toUpperCase() ?? "?"}
            </Avatar>
            <Text fw={800} ta="center" lineClamp={1} size="lg">
              {player?.displayName ?? "—"}
            </Text>
            {player ? (
              <>
                <Badge color={rankColors[player.rank.id] ?? "gray"} variant="light">
                  {dataName(player.rank)}
                </Badge>
                <Text size="sm" c="dimmed" fw={600}>
                  {player.mmr} MMR
                </Text>
              </>
            ) : null}
            <Box
              style={{
                height,
                width: "100%",
                marginTop: 8,
                borderRadius: "10px 10px 0 0",
                background: `linear-gradient(180deg, var(--mantine-color-${color}), transparent)`,
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "center",
                paddingTop: 10,
              }}
            >
              <Text fw={900} fz={30} c="dark.8">
                {place}
              </Text>
            </Box>
          </Stack>
        ))}
      </Group>
    </Card>
  );
}

// Item 6: ver o perfil de qualquer jogador no site. Ao clicar numa linha do ranking, abre este modal
// compacto, que busca o perfil pelo endpoint já existente (/api/players/discord/:id, com dados da
// Steam). Reaproveita rótulos que já existem, então quase não precisa de tradução nova.
function PlayerProfileModal({ discordUserId, onClose }) {
  const { t, dataName } = useI18n();
  const [state, setState] = useState({ status: "idle", profile: null });

  useEffect(() => {
    if (!discordUserId) return undefined;
    let active = true;
    setState({ status: "loading", profile: null });
    getJson(`/api/players/discord/${discordUserId}`)
      .then((profile) => {
        if (active) setState({ status: "ready", profile });
      })
      .catch(() => {
        if (active) setState({ status: "error", profile: null });
      });
    return () => {
      active = false;
    };
  }, [discordUserId]);

  const profile = state.profile;
  const steam = profile?.steam?.linked ? profile.steam : null;

  return (
    <Modal
      opened={Boolean(discordUserId)}
      onClose={onClose}
      title={t("profile.badge")}
      centered
      radius="lg"
    >
      {state.status === "loading" && (
        <Center py="xl">
          <Loader />
        </Center>
      )}
      {state.status === "error" && <Text c="dimmed">{t("profile.notFound")}</Text>}
      {state.status === "ready" && profile && (
        <Stack gap="md">
          <Group>
            <Avatar src={profile.discordAvatarUrl ?? steam?.avatarUrl ?? null} radius="xl" size="lg" color="gold">
              {profile.displayName?.[0]?.toUpperCase() ?? "?"}
            </Avatar>
            <div>
              <Group gap="xs" align="center">
                <Text fw={800} size="lg">
                  {profile.displayName}
                </Text>
                {steam?.playingThisGame && (
                  <Badge color="green" variant="light">
                    {t("profile.playingNow")}
                  </Badge>
                )}
              </Group>
              <Group gap="xs" mt={4}>
                <Text c="dimmed" size="sm">
                  {dataName(profile.position)}
                </Text>
                <Badge variant="light" color="gold">
                  {dataName(profile.rank)}
                </Badge>
                {profile.rankingPosition && (
                  <Text c="dimmed" size="sm">
                    #{profile.rankingPosition}
                  </Text>
                )}
              </Group>
            </div>
          </Group>

          <SimpleGrid cols={3}>
            {[
              { label: t("col.mmr"), value: profile.mmr },
              { label: t("col.winLoss"), value: `${profile.wins}\u2013${profile.losses}` },
              { label: t("col.winRate"), value: `${profile.winRate.toFixed(0)}%` },
            ].map((stat) => (
              <div key={stat.label}>
                <Text size="xs" c="dimmed" tt="uppercase">
                  {stat.label}
                </Text>
                <Text fw={800} size="lg">
                  {stat.value}
                </Text>
              </div>
            ))}
          </SimpleGrid>

          {steam && (
            <Group
              justify="space-between"
              gap="sm"
              style={{ borderTop: "1px solid var(--mantine-color-default-border)", paddingTop: 12 }}
            >
              {steam.achievements && (
                <Text size="sm" c="dimmed">
                  {t("profile.achievements")}:{" "}
                  <b>
                    {steam.achievements.unlocked}/{steam.achievements.total}
                  </b>
                </Text>
              )}
              {steam.playtimeMinutes != null && (
                <Text size="sm" c="dimmed">
                  {t("profile.playtime")}: <b>{Math.round(steam.playtimeMinutes / 60)}h</b>
                </Text>
              )}
              {steam.profileUrl && (
                <Anchor href={steam.profileUrl} target="_blank" rel="noopener noreferrer" size="sm">
                  Steam
                </Anchor>
              )}
            </Group>
          )}
        </Stack>
      )}
    </Modal>
  );
}

function PlayersTab() {
  const { t, dataName } = useI18n();
  const [page, setPage] = useState(1);
  const [ranking, setRanking] = useState({ status: "loading", data: null });
  const [profileFor, setProfileFor] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setRanking((current) => ({ status: "loading", data: current.data }));
    fetch(`/api/players/ranking?page=${page}&pageSize=10`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("indisponível");
        return response.json();
      })
      .then((data) => {
        setRanking({ status: "ready", data });
        if (data.page !== page) setPage(data.page);
      })
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError")
          setRanking((current) => ({ status: "error", data: current.data }));
      });
    return () => controller.abort();
  }, [page]);

  const data = ranking.data;
  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" mb="md">
          {t("players.badge")}
        </Badge>
        <Title order={1}>{t("players.title")}</Title>
        <Text c="dimmed" size="lg" maw={760} mt="sm">
          {t("players.subtitle")}
        </Text>
      </Box>
      <PlayerProfileModal discordUserId={profileFor} onClose={() => setProfileFor(null)} />
      {data && data.page === 1 && data.items.length > 0 ? (
        <PlayerPodium players={data.items} />
      ) : null}
      <Card withBorder padding="lg" radius="lg">
        {ranking.status === "error" && !data ? (
          <Alert color="gold" title={t("players.errorTitle")}>
            {t("players.errorBody")}
          </Alert>
        ) : data && data.items.length === 0 ? (
          <Center py="xl">
            <Text c="dimmed">{t("players.empty")}</Text>
          </Center>
        ) : data ? (
          <>
            <Table.ScrollContainer minWidth={760}>
              <Table striped highlightOnHover verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t("col.rankNumber")}</Table.Th>
                    <Table.Th>{t("col.player")}</Table.Th>
                    <Table.Th>{t("col.position")}</Table.Th>
                    <Table.Th>{t("col.rank")}</Table.Th>
                    <Table.Th ta="right">{t("col.mmr")}</Table.Th>
                    <Table.Th ta="right">{t("col.winLoss")}</Table.Th>
                    <Table.Th ta="right">{t("col.winRate")}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.items.map((player) => (
                    <Table.Tr
                      key={player.id}
                      onClick={() => setProfileFor(player.discordUserId)}
                      style={{ cursor: "pointer" }}
                    >
                      <Table.Td fw={700}>{player.rankingPosition}</Table.Td>
                      <Table.Td>
                        <Group gap="sm" wrap="nowrap">
                          <Avatar
                            src={player.discordAvatarUrl ?? null}
                            radius="xl"
                            size="sm"
                            color="gold"
                          >
                            {player.displayName?.[0]?.toUpperCase() ?? "?"}
                          </Avatar>
                          <Text fw={600}>{player.displayName}</Text>
                        </Group>
                      </Table.Td>
                      <Table.Td>{dataName(player.position)}</Table.Td>
                      <Table.Td>
                        <Badge color={rankColors[player.rank.id] ?? "gray"} variant="light">
                          {dataName(player.rank)}
                        </Badge>
                      </Table.Td>
                      <Table.Td ta="right" fw={700}>
                        {player.mmr}
                      </Table.Td>
                      <Table.Td ta="right">
                        {player.wins}–{player.losses}
                      </Table.Td>
                      <Table.Td ta="right">{player.winRate.toFixed(2)}%</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            <Center mt="lg">
              <Pagination value={data.page} total={data.totalPages} onChange={setPage} withEdges />
            </Center>
          </>
        ) : (
          <Center py="xl">
            <Loader />
          </Center>
        )}
      </Card>
    </Stack>
  );
}

/** Conteúdo expandido de um clube: estatísticas de campeonato e lista de membros. @param {{ state: any, t: (k: string, p?: any) => string }} props */
function ClubDetailPanel({ state, t }) {
  if (!state || state.status === "loading") {
    return (
      <Center py="md">
        <Loader size="sm" />
      </Center>
    );
  }
  if (state.status === "error" || !state.data) {
    return (
      <Text c="dimmed" size="sm">
        {t("clubs.detailError")}
      </Text>
    );
  }
  const { members, stats } = state.data;
  return (
    <Stack gap="md" py="xs">
      <Group gap="lg">
        <Text size="sm">
          <b>{t("col.winRate")}:</b> {stats.winRate.toFixed(2)}%
        </Text>
        <Text size="sm">
          <b>{t("col.winLoss")}:</b> {stats.wins}–{stats.losses}
        </Text>
      </Group>
      <Box>
        <Text fw={600} size="sm" mb={4}>
          {t("clubs.recentMatches")}
        </Text>
        {stats.recentMatches.length === 0 ? (
          <Text c="dimmed" size="sm">
            {t("clubs.noMatches")}
          </Text>
        ) : (
          <Stack gap={4}>
            {stats.recentMatches.map((match) => (
              <Group key={match.id} gap="xs">
                <Badge size="sm" variant="outline" color="gray">{t("clubs.typeChampionship")}</Badge>
                <Badge
                  size="sm"
                  variant="light"
                  color={
                    match.result === "WIN" ? "green" : match.result === "LOSS" ? "red" : "gray"
                  }
                >
                  {match.result === "WIN"
                    ? t("clubs.win")
                    : match.result === "LOSS"
                      ? t("clubs.loss")
                      : t("clubs.noResult")}
                </Badge>
                <ClubCrest crestUrl={match.opponentCrestUrl} name={match.opponentName} size={18} />
                <Text size="sm">
                  {match.opponentName ?? t("club.fallback")}
                  {match.clubScore != null && match.oppScore != null
                    ? ` · ${match.clubScore}–${match.oppScore}`
                    : ""}
                  {match.walkover ? " · W.O." : ""}
                </Text>
              </Group>
            ))}
          </Stack>
        )}
      </Box>
      {stats.recentChallenges && stats.recentChallenges.length > 0 ? (
        <Box>
          <Text fw={600} size="sm" mb={4} className="sporty-title">
            {t("clubs.recentChallenges")}
          </Text>
          <Stack gap={4}>
            {stats.recentChallenges.map((match) => (
              <Group key={match.id} gap="xs">
                <Badge size="sm" variant="outline" color="gray">{t("clubs.typeFriendly")}</Badge>
                <Badge
                  size="sm"
                  variant="light"
                  color={
                    match.result === "WIN" ? "green" : match.result === "LOSS" ? "red" : "gray"
                  }
                >
                  {match.result === "WIN"
                    ? t("clubs.win")
                    : match.result === "LOSS"
                      ? t("clubs.loss")
                      : t("clubs.draw")}
                </Badge>
                <ClubCrest crestUrl={match.opponentCrestUrl} name={match.opponentName} size={18} />
                <Text size="sm">
                  {match.opponentName ?? t("club.fallback")}
                  {match.clubScore != null && match.oppScore != null
                    ? ` · ${match.clubScore}–${match.oppScore}`
                    : ""}
                </Text>
              </Group>
            ))}
          </Stack>
        </Box>
      ) : null}
      <Box>
        <Text fw={600} size="sm" mb={4}>
          {t("clubs.members")} ({members.length})
        </Text>
        {members.length === 0 ? (
          <Text c="dimmed" size="sm">
            —
          </Text>
        ) : (
          <Stack gap={4}>
            {members.map((member) => (
              <Group key={member.id} gap="xs">
                <Text size="sm" fw={member.isFounder || member.isDirector ? 600 : 400}>
                  {member.name ?? t("clubs.anonymousMember")}
                </Text>
                {member.position ? (
                  <Text size="xs" c="dimmed">
                    {t(`pos.${member.position}`)}
                  </Text>
                ) : null}
                {member.isFounder ? (
                  <Badge size="xs" color="gold">
                    {t("clubs.founderTag")}
                  </Badge>
                ) : member.isDirector ? (
                  <Badge size="xs" color="gray" variant="light">
                    {t("clubs.directorTag")}
                  </Badge>
                ) : null}
              </Group>
            ))}
          </Stack>
        )}
      </Box>
    </Stack>
  );
}

// Item 13: pódio dos 3 maiores clubes no topo da página de Clubes. Espelha o PlayerPodium (2º–1º–3º),
// mostrando o nome, o recorde V×D, os títulos (🏆) e o aproveitamento de cada um.
// Escudo do clube (item 12/3c): a foto (URL) que o fundador define, exibida ao lado do nome do clube
// em todo o site (ranking, área de clubes, campeonato, chaveamento e histórico). Sem URL, mostra a
// inicial do clube. @param {{ crestUrl?: string | null, name?: string | null, size?: number }} props
function ClubCrest({ crestUrl, name, size = 22 }) {
  return (
    <Avatar src={crestUrl ?? null} alt="" size={size} radius="sm" color="gray">
      {name?.[0]?.toUpperCase() ?? "?"}
    </Avatar>
  );
}

function ClubPodium({ clubs }) {
  const { t } = useI18n();
  const slots = [
    { club: clubs[1], place: 2, medal: "🥈", height: 96, photo: 96, color: "gray-4" },
    { club: clubs[0], place: 1, medal: "🥇", height: 132, photo: 132, color: "yellow-5" },
    { club: clubs[2], place: 3, medal: "🥉", height: 74, photo: 80, color: "orange-5" },
  ];
  return (
    <Card withBorder padding="lg" radius="lg" className="sopo-fade-in">
      <Text fw={700} size="sm" c="dimmed" mb="lg" ta="center">
        {t("clubs.podium")}
      </Text>
      <Group align="flex-end" justify="center" gap="lg" grow className="podium-grid">
        {slots.map(({ club, place, medal, height, photo, color }) => (
          <Stack
            key={place}
            align="center"
            gap={8}
            className="podium-slot sopo-fade-in-2"
            style={{ opacity: club ? 1 : 0.35 }}
          >
            <Text fz={28} lh={1}>
              {medal}
            </Text>
            <Avatar
              src={club?.crestUrl ?? null}
              alt=""
              radius="md"
              size={photo}
              color="gray"
              className="podium-photo"
              style={{ border: `4px solid var(--mantine-color-${color})` }}
            >
              {club?.name?.[0]?.toUpperCase() ?? "?"}
            </Avatar>
            <Text
              fw={800}
              ta="center"
              lineClamp={1}
              size="lg"
              c={club?.colorHex ? undefined : "inherit"}
            >
              <span style={club?.colorHex ? { color: club.colorHex } : undefined}>
                {club?.name ?? "—"}
              </span>
            </Text>
            {club ? (
              <>
                <Text size="sm" c="dimmed" fw={600}>
                  {club.wins}–{club.losses} · {club.winRate.toFixed(0)}%
                </Text>
                <Text size="sm" c="dimmed">
                  🏆 {club.championshipTitles}
                </Text>
              </>
            ) : null}
            <Box
              style={{
                height,
                width: "100%",
                marginTop: 8,
                borderRadius: "10px 10px 0 0",
                background: `linear-gradient(180deg, var(--mantine-color-${color}), transparent)`,
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "center",
                paddingTop: 10,
              }}
            >
              <Text fw={900} fz={30} c="dark.8">
                {place}
              </Text>
            </Box>
          </Stack>
        ))}
      </Group>
    </Card>
  );
}

// Botão "Pedir contrato com o time" (item 2.2.1): fica à esquerda do painel do clube, na lista de
// clubes. Abre uma candidatura para aquele clube pelo mesmo fluxo do Discord (usa a posição do perfil
// do jogador); os diretores votam no painel privado que o bot cria. Exige estar logado e ter perfil.
function RequestContractButton({ clubId, clubName }) {
  const [state, setState] = useState("idle");
  const [message, setMessage] = useState(null);
  const request = async () => {
    setState("busy");
    setMessage(null);
    try {
      await postJson(`/api/clubs/${clubId}/request-contract`, {});
      setState("done");
    } catch (e) {
      setState("error");
      setMessage(e?.message ?? "Não foi possível pedir contrato.");
    }
  };
  if (state === "done") {
    return (
      <Text size="sm" c="teal" fw={600} style={{ minWidth: 160, maxWidth: 220 }}>
        ✅ Pedido enviado! Os diretores de {clubName} vão votar no Discord.
      </Text>
    );
  }
  return (
    <Stack gap={4} style={{ minWidth: 160 }}>
      <Button size="xs" color="gold" loading={state === "busy"} onClick={request}>
        Pedir contrato
      </Button>
      {state === "error" ? (
        <Text size="xs" c="red" maw={220}>
          {message}
        </Text>
      ) : null}
    </Stack>
  );
}

function ClubsTab() {
  const { t } = useI18n();
  const [clubs, setClubs] = useState({ status: "loading", data: [] });
  const [podium, setPodium] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [details, setDetails] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/clubs", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("indisponível");
        return response.json();
      })
      .then((data) => {
        setClubs({ status: "ready", data: data.clubs ?? [] });
        setPodium(data.podium ?? []);
      })
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError")
          setClubs({ status: "error", data: [] });
      });
    return () => controller.abort();
  }, []);

  // Carrega o detalhe do clube expandido sob demanda. Só considera "em cache" um detalhe já pronto:
  // um estado "loading" que ficou preso (ex.: o fetch foi abortado ao recolher rápido) ou um "error"
  // são refeitos ao reexpandir, em vez de travar num carregando eterno.
  useEffect(() => {
    if (!expandedId || details[expandedId]?.status === "ready") return;
    const controller = new AbortController();
    setDetails((current) => ({ ...current, [expandedId]: { status: "loading", data: null } }));
    fetch(`/api/clubs/${expandedId}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("indisponível");
        return response.json();
      })
      .then((data) =>
        setDetails((current) => ({ ...current, [expandedId]: { status: "ready", data } })),
      )
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError")
          setDetails((current) => ({ ...current, [expandedId]: { status: "error", data: null } }));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedId]);

  const toggle = useCallback((clubId) => {
    setExpandedId((current) => (current === clubId ? null : clubId));
  }, []);

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" color="gold" mb="md">
          {t("clubs.badge")}
        </Badge>
        <Title order={1}>{t("clubs.title")}</Title>
        <Text c="dimmed" size="lg" maw={760} mt="sm">
          {t("clubs.subtitle")}
        </Text>
      </Box>
      {podium.length > 0 && <ClubPodium clubs={podium} />}
      <Card withBorder padding="lg" radius="lg">
        {clubs.status === "error" ? (
          <Alert color="gold" title={t("clubs.errorTitle")}>
            {t("clubs.errorBody")}
          </Alert>
        ) : clubs.status === "loading" ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : clubs.data.length === 0 ? (
          <Center py="xl">
            <Text c="dimmed">{t("clubs.empty")}</Text>
          </Center>
        ) : (
          <>
            <Text c="dimmed" size="sm" mb="sm">
              {t("clubs.expandHint")}
            </Text>
            <Table.ScrollContainer minWidth={720}>
              <Table striped highlightOnHover verticalSpacing="lg" fz="md">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t("col.club")}</Table.Th>
                    <Table.Th>{t("col.country")}</Table.Th>
                    <Table.Th>{t("col.league")}</Table.Th>
                    <Table.Th ta="right">{t("col.points")}</Table.Th>
                    <Table.Th ta="right">{t("col.titles")}</Table.Th>
                    <Table.Th>{t("col.founder")}</Table.Th>
                    <Table.Th>{t("col.directors")}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {clubs.data.map((club) => (
                    <Fragment key={club.id}>
                      <Table.Tr style={{ cursor: "pointer" }} onClick={() => toggle(club.id)}>
                        <Table.Td>
                          <Group gap="xs">
                            <Text c="dimmed" span>
                              {expandedId === club.id ? "▾" : "▸"}
                            </Text>
                            <Box
                              w={10}
                              h={10}
                              style={{ borderRadius: 3, background: club.colorHex ?? "#495057" }}
                            />
                            <ClubCrest crestUrl={club.crestUrl} name={club.name} size={52} />
                            <Text fw={700} size="lg">
                              {club.name}
                            </Text>
                          </Group>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{club.country ?? "—"}</Text>
                        </Table.Td>
                        <Table.Td>
                          <Badge variant="light">{t(`league.${club.league}`)}</Badge>
                        </Table.Td>
                        <Table.Td ta="right" fw={700}>
                          {club.clubPoints}
                        </Table.Td>
                        <Table.Td ta="right" fw={800} c="gold">
                          {club.championshipTitles}
                        </Table.Td>
                        <Table.Td>{club.founderName}</Table.Td>
                        <Table.Td>{club.directorNames.join(", ") || "—"}</Table.Td>
                      </Table.Tr>
                      {expandedId === club.id ? (
                        <Table.Tr>
                          <Table.Td
                            colSpan={7}
                            style={{ background: "var(--mantine-color-default-hover)" }}
                          >
                            <Group align="flex-start" gap="md">
                              <RequestContractButton clubId={club.id} clubName={club.name} />
                              <div style={{ flex: 1, minWidth: 260 }}>
                                <Group align="flex-start" gap="md">
                              <RequestContractButton clubId={club.id} clubName={club.name} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <ClubDetailPanel state={details[club.id]} t={t} />
                              </div>
                            </Group>
                              </div>
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      ) : null}
                    </Fragment>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )}
      </Card>
    </Stack>
  );
}

// "Meu Clube": o jogador logado vê o clube que integra (sincronizado do Discord pelo backend) e, se
// for fundador, inscreve o clube num campeonato aberto por aqui. Reusa <ClubDetailPanel> para os
// membros e as estatísticas (mesma rota pública /api/clubs/:id). Dissolver/transferir/trocar diretor
// continuam pelo Discord — a web só faz a inscrição.
// Perfil do jogador logado + vínculo com a Steam (2.0.0): selo verificado, "jogando agora",
// conquistas e totais de carreira. O selo/estatísticas são públicos (vêm do perfil), mas vincular e
// desvincular exigem estar logado (é o próprio jogador).
function MyProfileTab({ me }) {
  const { t, dataName } = useI18n();
  const [data, setData] = useState({ status: "loading", profile: null });
  const [busy, setBusy] = useState(false);
  const authenticated = Boolean(me?.authenticated);
  const userId = me?.user?.id ?? null;

  const reload = useCallback(() => {
    if (!userId) return;
    setData({ status: "loading", profile: null });
    getJson(`/api/players/discord/${userId}`)
      .then((profile) => setData({ status: "ready", profile }))
      .catch(() => setData({ status: "error", profile: null }));
  }, [userId]);

  useEffect(() => {
    if (authenticated) reload();
  }, [authenticated, reload]);

  const unlinkSteam = async () => {
    setBusy(true);
    try {
      await postJson("/api/steam/unlink", {});
      reload();
    } catch {
      // silencioso: o botão volta a habilitar e a pessoa tenta de novo se precisar.
    } finally {
      setBusy(false);
    }
  };

  if (!authenticated) {
    return (
      <Stack gap="lg">
        <Box className="hero">
          <Badge variant="light" color="gold" mb="md">
            {t("profile.badge")}
          </Badge>
          <Title order={1}>{t("profile.title")}</Title>
          <Text c="dimmed" size="lg" maw={760} mt="sm">
            {t("profile.loginPrompt")}
          </Text>
          <Button
            mt="md"
            onClick={() => {
              window.location.href = "/api/auth/discord/login";
            }}
          >
            {t("auth.login")}
          </Button>
        </Box>
      </Stack>
    );
  }

  if (data.status === "loading")
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  if (data.status === "error" || !data.profile) {
    return (
      <Stack gap="lg">
        <Box className="hero">
          <Badge variant="light" color="gold" mb="md">
            {t("profile.badge")}
          </Badge>
          <Title order={1}>{t("profile.title")}</Title>
          <Text c="dimmed" size="lg" mt="sm">
            {t("profile.notFound")}
          </Text>
        </Box>
      </Stack>
    );
  }

  const p = data.profile;
  const steam = p.steam ?? { linked: false };

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" color="gold" mb="md">
          {t("profile.badge")}
        </Badge>
        <Title order={1}>{p.displayName}</Title>
        <Text c="dimmed" size="lg" mt="sm">
          {dataName(p.rank)} · {p.mmr} MMR · {dataName(p.position)} · {p.wins}W / {p.losses}L
        </Text>
      </Box>

      <Card withBorder radius="lg" p="lg">
        <Group justify="space-between" mb="md">
          <Title order={3}>Steam</Title>
          {steam.linked ? (
            <Badge color={steam.playingThisGame ? "teal" : "gold"} variant="light">
              {steam.playingThisGame ? t("profile.playingNow") : t("profile.steamVerified")}
            </Badge>
          ) : null}
        </Group>

        {!steam.linked ? (
          <Stack gap="sm" align="flex-start">
            <Text c="dimmed">{t("profile.steamLinkHint")}</Text>
            <Button
              onClick={() => {
                window.location.href = "/api/auth/steam/login";
              }}
            >
              {t("profile.linkSteam")}
            </Button>
          </Stack>
        ) : (
          <Stack gap="sm" align="flex-start">
            <Group gap="sm">
              {steam.avatarUrl ? <Avatar src={steam.avatarUrl} radius="xl" /> : null}
              <div>
                <Text fw={700}>{steam.personaName ?? "Steam"}</Text>
                {steam.profileUrl ? (
                  <Anchor href={steam.profileUrl} target="_blank" size="sm">
                    {t("profile.openSteam")}
                  </Anchor>
                ) : null}
              </div>
            </Group>
            {steam.playingThisGame ? (
              <Text c="teal">
                {t("profile.playingNow")}
                {steam.playingName ? ` — ${steam.playingName}` : ""}
              </Text>
            ) : null}
            {steam.achievements ? (
              <Text>
                {t("profile.achievements")}: {steam.achievements.unlocked}/
                {steam.achievements.total}
              </Text>
            ) : null}
            {typeof steam.playtimeMinutes === "number" && steam.playtimeMinutes > 0 ? (
              <Text>
                {t("profile.playtime")}: {Math.round(steam.playtimeMinutes / 60)}h
              </Text>
            ) : null}
            {steam.stats?.length ? (
              <div>
                <Text fw={700} mb={4}>
                  {t("profile.careerStats")}
                </Text>
                <Group gap="xs">
                  {steam.stats.map((s) => (
                    <Badge key={s.name} variant="light" color="gray">
                      {s.name.replace(/_/g, " ")}: {s.value}
                    </Badge>
                  ))}
                </Group>
              </div>
            ) : null}
            <Button variant="subtle" color="red" loading={busy} onClick={unlinkSteam}>
              {t("profile.unlinkSteam")}
            </Button>
          </Stack>
        )}
      </Card>
    </Stack>
  );
}

// Amistosos no site (item 5 — paridade com o /desafio do Discord). Só o fundador vê/usa. Cria
// desafios, aceita/recusa/cancela, reporta o placar e confirma — tudo pelo mesmo backend do Discord.
function ClubFriendliesPanel({ clubId }) {
  const [challenges, setChallenges] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [opponent, setOpponent] = useState(null);
  const [schedule, setSchedule] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(() => {
    getJson("/api/challenges")
      .then((r) => setChallenges(r.challenges ?? []))
      .catch(() => setChallenges([]));
    getJson("/api/clubs")
      .then((r) => setClubs(r.clubs ?? []))
      .catch(() => setClubs([]));
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);

  const clubName = (id) => (id === clubId ? "Seu clube" : (clubs.find((c) => c.id === id)?.name ?? id));

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(e?.message ?? "Erro.");
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      if (!opponent) throw new Error("Escolha um clube adversário.");
      await postJson("/api/challenges", { opponentClubId: opponent, scheduledAt: schedule || null });
      setOpponent(null);
      setSchedule("");
    });

  const report = (id) =>
    run(async () => {
      const cs = Number(window.prompt("Placar do mandante (challenger):"));
      const os = Number(window.prompt("Placar do visitante (opponent):"));
      if (!Number.isFinite(cs) || !Number.isFinite(os)) throw new Error("Placar inválido.");
      await postJson(`/api/challenges/${id}/report`, { challengerScore: cs, opponentScore: os });
    });

  // Notificação: amistosos recebidos (sou o adversário) ainda em aberto aguardam MINHA resposta.
  // Mostro um aviso no topo e ordeno esses primeiro, para a aprovação ficar visível e à mão.
  const pendingIncoming = challenges.filter(
    (c) => c.status === "OPEN" && c.opponentClubId === clubId,
  );
  const rankChallenge = (c) =>
    c.status === "OPEN" && c.opponentClubId === clubId ? 0 : c.status === "OPEN" ? 1 : 2;
  const sortedChallenges = [...challenges].sort((a, b) => rankChallenge(a) - rankChallenge(b));

  return (
    <Card withBorder padding="lg" radius="lg" mt="md">
      <Title order={3} className="sporty-title" size="h4" mb="sm">
        Amistosos
      </Title>
      {pendingIncoming.length > 0 ? (
        <Alert color="gold" variant="light" mb="sm" title="Desafios para responder">
          Você tem {pendingIncoming.length} amistoso{pendingIncoming.length > 1 ? "s" : ""} aguardando
          sua resposta — aceite ou recuse abaixo.
        </Alert>
      ) : null}
      <Group align="flex-end" gap="xs" mb="sm" wrap="wrap">
        <Select
          placeholder="Clube adversário"
          searchable
          value={opponent}
          onChange={setOpponent}
          data={clubs.filter((c) => c.id !== clubId).map((c) => ({ value: c.id, label: c.name }))}
          style={{ minWidth: 220 }}
        />
        <TextInput
          type="datetime-local"
          value={schedule}
          onChange={(e) => setSchedule(e.currentTarget.value)}
        />
        <Button onClick={create} loading={busy}>
          Criar desafio
        </Button>
      </Group>
      {error ? (
        <Text c="red" size="sm" mb="xs">
          {error}
        </Text>
      ) : null}
      <Stack gap="xs">
        {challenges.length === 0 ? (
          <Text c="dimmed" size="sm">
            Nenhum amistoso ativo.
          </Text>
        ) : (
          sortedChallenges.map((c) => {
            const reported =
              c.reportChallengerScore !== null && c.reportChallengerScore !== undefined;
            const isChallenger = c.challengerClubId === clubId;
            return (
              <Card key={c.id} withBorder padding="sm" radius="md">
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={600}>
                    {clubName(c.challengerClubId)} × {clubName(c.opponentClubId)}{" "}
                    <Badge size="sm" variant="light" color="gray">
                      {c.status}
                      {reported ? " · reportado" : ""}
                    </Badge>
                  </Text>
                  <Group gap="xs">
                    {c.status === "OPEN" && !isChallenger ? (
                      <Button size="xs" onClick={() => run(() => postJson(`/api/challenges/${c.id}/accept`))}>
                        Aceitar
                      </Button>
                    ) : null}
                    {c.status === "OPEN" ? (
                      <Button
                        size="xs"
                        variant="light"
                        color="red"
                        onClick={() =>
                          run(() => postJson(`/api/challenges/${c.id}/${isChallenger ? "cancel" : "decline"}`))
                        }
                      >
                        {isChallenger ? "Cancelar" : "Recusar"}
                      </Button>
                    ) : null}
                    {c.status === "ACCEPTED" && !reported ? (
                      <Button size="xs" onClick={() => report(c.id)}>
                        Reportar placar
                      </Button>
                    ) : null}
                    {c.status === "ACCEPTED" && reported ? (
                      <>
                        <Button size="xs" onClick={() => run(() => postJson(`/api/challenges/${c.id}/confirm`))}>
                          Confirmar
                        </Button>
                        <Button
                          size="xs"
                          variant="light"
                          onClick={() => run(() => postJson(`/api/challenges/${c.id}/contest`))}
                        >
                          Contestar
                        </Button>
                      </>
                    ) : null}
                  </Group>
                </Group>
              </Card>
            );
          })
        )}
      </Stack>
    </Card>
  );
}

// Criação de clube pelo site (item 5). O fundador preenche nome/cor/país e cola o Discord ID dos 4
// jogadores; o consentimento deles e a aprovação do admin acontecem pelo Discord.
function CreateClubForm({ onCreated }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#FFBF00");
  const [country, setCountry] = useState("");
  const [members, setMembers] = useState(["", "", "", ""]);
  const [directors, setDirectors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  // Diretório de jogadores para escolher os convidados pelo NOME (não pelo ID).
  const [directory, setDirectory] = useState([]);
  useEffect(() => {
    getJson("/api/players/directory")
      .then((r) => setDirectory(r.players ?? []))
      .catch(() => setDirectory([]));
  }, []);
  const playerOptions = directory.map((p) => ({ value: p.discordUserId, label: p.displayName }));
  const nameFor = (id) => directory.find((p) => p.discordUserId === id)?.displayName ?? id;

  const setMember = (i, v) => setMembers((m) => m.map((x, j) => (j === i ? v : x)));
  const validMembers = members.map((m) => m.trim()).filter(Boolean);
  const toggleDirector = (id) =>
    setDirectors((d) => (d.includes(id) ? d.filter((x) => x !== id) : d.length < 2 ? [...d, id] : d));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/my-club/create", {
        name,
        color,
        country,
        memberDiscordUserIds: validMembers,
        directorDiscordUserIds: directors,
      });
      onCreated?.();
      setDone(true);
    } catch (e) {
      setError(e?.message ?? "Erro ao criar o clube.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Card withBorder padding="lg" radius="lg">
        <Title order={3} className="sporty-title" size="h4" mb="xs">
          Clube enviado ✅
        </Title>
        <Text size="sm" c="dimmed">
          Os 4 jogadores convidados receberão um convite por DM no Discord para aceitar. Depois que
          todos aceitarem e um admin aprovar, o clube é criado e os canais aparecem. Acompanhe pelo
          Discord.
        </Text>
      </Card>
    );
  }

  return (
    <Card withBorder padding="lg" radius="lg">
      <Title order={3} className="sporty-title" size="h4" mb="xs">
        Criar clube
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        Preencha os dados e escolha os 4 jogadores pelo nome. Eles recebem o convite por DM no Discord
        (ou no canal de criação) para aceitar; depois um admin aprova e os canais são criados.
      </Text>
      <Stack gap="xs">
        <TextInput
          label="Nome do clube"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Group>
          <TextInput
            label="Cor (hex)"
            value={color}
            onChange={(e) => setColor(e.currentTarget.value)}
            w={130}
          />
          <TextInput
            label="País (código, ex: BR)"
            value={country}
            onChange={(e) => setCountry(e.currentTarget.value)}
            w={180}
          />
        </Group>
        <Text fw={600} size="sm">
          Membros — escolha os 4 jogadores pelo nome
        </Text>
        {members.map((m, i) => {
          const takenElsewhere = members.filter((_, j) => j !== i);
          const options = playerOptions.filter(
            (opt) => opt.value === m || !takenElsewhere.includes(opt.value),
          );
          return (
            <Select
              // biome-ignore lint/suspicious/noArrayIndexKey: campos fixos (4 slots)
              key={i}
              placeholder={`Jogador ${i + 1} — busque pelo nome`}
              searchable
              clearable
              value={m || null}
              onChange={(value) => setMember(i, value ?? "")}
              data={options}
              nothingFoundMessage="Nenhum jogador encontrado"
            />
          );
        })}
        <Text fw={600} size="sm">
          Diretores — escolha 2 entre os membros acima
        </Text>
        <Group gap="xs">
          {validMembers.length === 0 ? (
            <Text size="sm" c="dimmed">
              Escolha os jogadores primeiro.
            </Text>
          ) : (
            validMembers.map((id) => (
              <Button
                key={id}
                size="xs"
                variant={directors.includes(id) ? "filled" : "outline"}
                onClick={() => toggleDirector(id)}
              >
                {nameFor(id)}
              </Button>
            ))
          )}
        </Group>
        {error ? (
          <Text c="red" size="sm">
            {error}
          </Text>
        ) : null}
        <Button onClick={submit} loading={busy}>
          Criar clube
        </Button>
      </Stack>
    </Card>
  );
}

function MyClubTab({ me }) {
  const { t } = useI18n();
  const [data, setData] = useState({ status: "loading", club: null, openChampionships: [] });
  const [detail, setDetail] = useState({ status: "loading", data: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const authenticated = Boolean(me?.authenticated);

  const reload = useCallback(() => {
    setData((current) => ({ ...current, status: "loading" }));
    getJson("/api/my-club")
      .then((payload) =>
        setData({
          status: "ready",
          club: payload.club ?? null,
          openChampionships: payload.openChampionships ?? [],
        }),
      )
      .catch(() => setData({ status: "error", club: null, openChampionships: [] }));
  }, []);

  useEffect(() => {
    if (authenticated) reload();
  }, [authenticated, reload]);

  const club = data.club;
  const clubId = club?.id ?? null;
  // Carrega membros + estatísticas do clube sob demanda (mesma rota pública da aba Clubes) para reusar
  // o <ClubDetailPanel>. Só dispara quando já há um clube.
  useEffect(() => {
    if (!clubId) return;
    const controller = new AbortController();
    setDetail({ status: "loading", data: null });
    fetch(`/api/clubs/${clubId}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("indisponível");
        return response.json();
      })
      .then((detailData) => setDetail({ status: "ready", data: detailData }))
      .catch((caught) => {
        if (caught instanceof Error && caught.name !== "AbortError")
          setDetail({ status: "error", data: null });
      });
    return () => controller.abort();
  }, [clubId]);

  const enroll = async (championshipId) => {
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/my-club/enroll", { championshipId });
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  // Escudo do clube por URL (item 3c): só o fundador define/remove. Sincroniza o campo quando o
  // clube carrega e salva via API (validação de https/fundador roda no servidor).
  const [crestInput, setCrestInput] = useState("");
  useEffect(() => {
    setCrestInput(club?.crestUrl ?? "");
  }, [club?.crestUrl]);

  const saveCrest = async () => {
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/my-club/crest", { crestUrl: crestInput.trim() || null });
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" color="gold" mb="md">
          {t("myclub.badge")}
        </Badge>
        <Title order={1}>{t("myclub.title")}</Title>
        <Text c="dimmed" size="lg" maw={760} mt="sm">
          {t("myclub.subtitle")}
        </Text>
      </Box>
      <Box className="club-banner" />

      {me?.loading ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : !authenticated ? (
        <Card withBorder padding="lg" radius="lg">
          <Center py="xl">
            <Text c="dimmed">{t("myclub.loginPrompt")}</Text>
          </Center>
        </Card>
      ) : data.status === "loading" && !club ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : data.status === "error" ? (
        <Alert color="gold" title={t("clubs.errorTitle")}>
          {t("clubs.errorBody")}
        </Alert>
      ) : !club ? (
        authenticated ? (
          <CreateClubForm onCreated={() => {}} />
        ) : (
          <Card withBorder padding="lg" radius="lg">
            <Center py="xl">
              <Text c="dimmed">{t("myclub.noClub")}</Text>
            </Center>
          </Card>
        )
      ) : (
        <>
          <Card withBorder padding="lg" radius="lg">
            <Group gap="xs" mb="xs">
              {club.crestUrl ? (
                <Avatar src={club.crestUrl} alt="" size={34} radius="sm" />
              ) : (
                <Box
                  w={14}
                  h={14}
                  style={{ borderRadius: 4, background: club.colorHex ?? "#495057" }}
                />
              )}
              <Title order={2} size="h3">
                {club.name}
              </Title>
              {club.isFounder ? (
                <Badge color="gold">{t("clubs.founderTag")}</Badge>
              ) : club.isDirector ? (
                <Badge color="gray" variant="light">
                  {t("clubs.directorTag")}
                </Badge>
              ) : null}
            </Group>
            <Group gap="md" mb="xs">
              <Badge variant="light">{t(`league.${club.league}`)}</Badge>
              {club.country ? (
                <Text size="sm" c="dimmed">
                  {club.country}
                </Text>
              ) : null}
              <Text size="sm" c="dimmed">
                {t("col.points")}: <b>{club.clubPoints}</b>
              </Text>
              <Text size="sm" c="dimmed">
                {t("col.titles")}: <b>{club.championshipTitles}</b>
              </Text>
            </Group>
            <ClubDetailPanel state={detail} t={t} />
            {club.isFounder ? <ClubFriendliesPanel clubId={club.id} /> : null}
          </Card>

          {club.isFounder && (
            <Card
              withBorder
              padding="lg"
              radius="lg"
              style={{ borderColor: "var(--mantine-color-yellow-8)" }}
            >
              <Title order={3} size="h4" mb="xs">
                {t("myclub.crestTitle")}
              </Title>
              <Text c="dimmed" size="sm" mb="sm">
                {t("myclub.crestHelp")}
              </Text>
              <Group align="flex-end" gap="sm" wrap="nowrap">
                {crestInput ? (
                  <Avatar src={crestInput} alt="" size={42} radius="sm" />
                ) : null}
                <TextInput
                  style={{ flex: 1 }}
                  label={t("myclub.crestLabel")}
                  placeholder="https://..."
                  value={crestInput}
                  onChange={(event) => setCrestInput(event.currentTarget.value)}
                />
                <Button color="gold" loading={busy} onClick={saveCrest}>
                  {t("myclub.crestSave")}
                </Button>
              </Group>
            </Card>
          )}

          {club.isFounder && (
            <Card
              withBorder
              padding="lg"
              radius="lg"
              style={{ borderColor: "var(--mantine-color-yellow-8)" }}
            >
              <Title order={3} size="h4" mb="xs">
                {t("myclub.enrollTitle")}
              </Title>
              {error && (
                <Alert color="red" mb="md" withCloseButton onClose={() => setError(null)}>
                  {error}
                </Alert>
              )}
              {data.openChampionships.length === 0 ? (
                <Text c="dimmed" size="sm">
                  {t("myclub.noOpenChamps")}
                </Text>
              ) : (
                <Stack gap="sm">
                  {data.openChampionships.map((championship) => (
                    <Group key={championship.id} justify="space-between">
                      <Text size="sm" fw={600}>
                        {championship.name
                          ? championship.name
                          : `${LANGUAGE_LABELS[championship.language] ?? championship.language} ${championship.teamSize}v${championship.teamSize}`}
                      </Text>
                      {championship.entryStatus === null ? (
                        <Button
                          size="xs"
                          color="green"
                          loading={busy}
                          onClick={() => enroll(championship.id)}
                        >
                          {t("myclub.enroll")}
                        </Button>
                      ) : championship.entryStatus === "PENDING" ? (
                        <Badge color="gold" variant="light">
                          {t("myclub.enrolledPending")}
                        </Badge>
                      ) : championship.entryStatus === "APPROVED" ? (
                        <Badge color="green" variant="light">
                          {t("myclub.enrolledApproved")}
                        </Badge>
                      ) : null}
                    </Group>
                  ))}
                </Stack>
              )}
              <Text c="dimmed" size="xs" mt="md">
                {t("myclub.manageHint")}
              </Text>
            </Card>
          )}
        </>
      )}
    </Stack>
  );
}

// "Partidas": o jogador logado cria ou entra numa fila de partida (5v5/6v6, MIX/NORMAL). A lista de
// filas abertas é pública e se atualiza sozinha a cada 10s. A partida em si — check-in, formação de
// times, resultado e votação — acontece no Discord; a web só monta a fila.
function MatchesTab({ me }) {
  const { t } = useI18n();
  const [queues, setQueues] = useState({ status: "loading", items: [] });
  const [size, setSize] = useState("5");
  const [mode, setMode] = useState("MIX");
  const [language, setLanguage] = useState("EN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const authenticated = Boolean(me?.authenticated);

  // Carrega as filas abertas. Rota pública; aceita um AbortSignal para cancelar no unmount/poll.
  const load = useCallback((signal) => {
    return fetch("/api/matches/open", { credentials: "include", signal })
      .then((response) => {
        if (!response.ok) throw new Error("indisponível");
        return response.json();
      })
      .then((data) => setQueues({ status: "ready", items: data.matches ?? [] }))
      .catch((caught) => {
        if (caught instanceof Error && caught.name !== "AbortError")
          setQueues((current) => ({ status: "error", items: current.items }));
      });
  }, []);

  // Busca ao montar e faz polling a cada 10s. O AbortController cancela a requisição em voo no unmount.
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), 10000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [load]);

  // Executa uma ação (criar/entrar/sair/goleiro) e recarrega a lista. A mensagem de erro vem do Error
  // lançado por postJson — já legível (fila cheia, já numa fila, perfil obrigatório, bloqueado…).
  const runAction = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" color="gold" mb="md">
          {t("matches.badge")}
        </Badge>
        <Title order={1}>{t("matches.title")}</Title>
        <Text c="dimmed" size="lg" maw={760} mt="sm">
          {t("matches.subtitle")}
        </Text>
        <Text c="dimmed" size="sm" mt="sm">
          {t("matches.discordHint")}
        </Text>
      </Box>

      {error && (
        <Alert color="red" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Card
        withBorder
        padding="lg"
        radius="lg"
        style={{ borderColor: "var(--mantine-color-yellow-8)" }}
      >
        <Title order={3} size="h4" mb="md">
          {t("matches.createTitle")}
        </Title>
        {authenticated ? (
          <Group align="flex-end">
            <Select
              label={t("matches.fieldSize")}
              value={size}
              onChange={(value) => setSize(value ?? "5")}
              data={[
                { value: "4", label: "4v4" },
                { value: "5", label: "5v5" },
                { value: "6", label: "6v6" },
                { value: "7", label: "7v7" },
              ]}
              w={110}
              comboboxProps={{ withinPortal: true }}
            />
            <Select
              label={t("matches.fieldMode")}
              value={mode}
              onChange={(value) => setMode(value ?? "MIX")}
              data={[
                { value: "MIX", label: "MIX" },
                { value: "NORMAL", label: "NORMAL" },
              ]}
              w={140}
              comboboxProps={{ withinPortal: true }}
            />
            <Select
              label={t("matches.fieldLanguage")}
              value={language}
              onChange={(value) => setLanguage(value ?? "EN")}
              data={[
                { value: "EN", label: "🇺🇸 EN" },
                { value: "ES_BR", label: "🇧🇷🇪🇸 ES-BR" },
              ]}
              w={160}
              comboboxProps={{ withinPortal: true }}
            />
            <Button
              color="green"
              loading={busy}
              onClick={() =>
                runAction(() =>
                  postJson("/api/matches", { teamSize: Number(size), mode, language }),
                )
              }
            >
              {t("matches.create")}
            </Button>
          </Group>
        ) : (
          <Text c="dimmed">{t("matches.loginPrompt")}</Text>
        )}
      </Card>

      {queues.status === "loading" && queues.items.length === 0 ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : queues.items.length === 0 ? (
        <Card withBorder padding="lg" radius="lg">
          <Text c="dimmed" ta="center">
            {t("matches.empty")}
          </Text>
        </Card>
      ) : (
        queues.items.map((queue) => (
          <MatchQueueCard
            key={queue.forumThreadId}
            queue={queue}
            me={me}
            busy={busy}
            runAction={runAction}
          />
        ))
      )}
    </Stack>
  );
}

// Um cartão de fila aberta: estado, lotação, goleiros e os membros (⭐ criador, 🧤 goleiro). As ações
// (entrar/sair/alternar goleiro) só aparecem para quem está logado e apenas enquanto a fila enche
// (FILLING); depois disso a partida seguiu para o Discord e só resta o selo de estado.
function MatchQueueCard({ queue, me, busy, runAction }) {
  const { t } = useI18n();
  const authenticated = Boolean(me?.authenticated);
  const myId = me?.user?.id;
  const myMember = authenticated
    ? queue.members.find((member) => member.discordUserId === myId)
    : null;
  const mine = Boolean(myMember);
  const isGoalkeeper = Boolean(myMember?.isGoalkeeper);
  const filling = queue.state === "FILLING";
  // Item 5: no modo NORMAL a escolha de time acontece em TEAM_FORMATION; mostramos os dois lados e,
  // para quem está na partida, os botões de escolher lado (sincronizados com o Discord pela ponte).
  const picking = queue.mode === "NORMAL" && queue.state === "TEAM_FORMATION";
  const myTeam = myMember?.team ?? null;
  const teamA = queue.members.filter((member) => member.team === "TEAM_A");
  const teamB = queue.members.filter((member) => member.team === "TEAM_B");
  const unassigned = queue.members.filter((member) => !member.team);
  const hasTeams = teamA.length > 0 || teamB.length > 0;
  const memberBadge = (member) => (
    <Badge
      key={member.discordUserId}
      size="sm"
      variant="light"
      color={member.isGoalkeeper ? "blue" : "gray"}
    >
      {member.isCreator ? "⭐ " : ""}
      {member.isGoalkeeper ? "🧤 " : ""}
      {member.name ?? "—"}
    </Badge>
  );

  return (
    <Card withBorder padding="lg" radius="lg">
      <Group justify="space-between" mb="xs">
        <Title order={3} size="h4">
          {`#${queue.queueNumber} · ${queue.teamSize}v${queue.teamSize} ${queue.mode}`}
        </Title>
        <Badge color={filling ? "gold" : "gray"} variant={filling ? "filled" : "light"}>
          {t(`matches.state.${queue.state}`)}
        </Badge>
      </Group>

      <Group gap="lg" mb="sm">
        <Text size="sm" c="dimmed">
          {t("matches.players")}:{" "}
          <b>
            {queue.players}/{queue.capacity}
          </b>
        </Text>
        <Text size="sm" c="dimmed">
          {t("matches.goalkeepers")}: <b>{queue.goalkeepers}/2</b>
        </Text>
      </Group>

      {queue.room && (
        <Alert color="green" variant="light" mb="sm" title={t("matches.room")}>
          <Text size="sm" fw={700}>
            {queue.room.name}
          </Text>
          <Text size="sm">
            {t("matches.password")}:{" "}
            <b>
              <code>{queue.room.password ?? "—"}</code>
            </b>
          </Text>
        </Alert>
      )}

      {queue.members.length > 0 &&
        (hasTeams ? (
          <Stack gap="xs" mb="sm">
            <Group gap="lg" align="flex-start" grow>
              <Box>
                <Text size="xs" fw={700} c="dimmed" mb={4}>
                  {t("matches.teamA")}
                </Text>
                <Group gap="xs">
                  {teamA.length > 0 ? (
                    teamA.map(memberBadge)
                  ) : (
                    <Text size="xs" c="dimmed">
                      —
                    </Text>
                  )}
                </Group>
              </Box>
              <Box>
                <Text size="xs" fw={700} c="dimmed" mb={4}>
                  {t("matches.teamB")}
                </Text>
                <Group gap="xs">
                  {teamB.length > 0 ? (
                    teamB.map(memberBadge)
                  ) : (
                    <Text size="xs" c="dimmed">
                      —
                    </Text>
                  )}
                </Group>
              </Box>
            </Group>
            {unassigned.length > 0 && (
              <Box>
                <Text size="xs" fw={700} c="dimmed" mb={4}>
                  {t("matches.unassigned")}
                </Text>
                <Group gap="xs">{unassigned.map(memberBadge)}</Group>
              </Box>
            )}
          </Stack>
        ) : (
          <Group gap="xs" mb="sm">
            {queue.members.map(memberBadge)}
          </Group>
        ))}

      {authenticated && filling && (
        <Group gap="xs">
          {mine ? (
            <>
              <Button
                color="red"
                loading={busy}
                onClick={() =>
                  runAction(() => postJson(`/api/matches/${queue.forumThreadId}/leave`))
                }
              >
                {t("matches.leave")}
              </Button>
              <Button
                variant="light"
                color="gray"
                loading={busy}
                onClick={() =>
                  runAction(() =>
                    postJson(`/api/matches/${queue.forumThreadId}/goalkeeper`, {
                      isGoalkeeper: !isGoalkeeper,
                    }),
                  )
                }
              >
                {isGoalkeeper ? t("matches.notGk") : t("matches.beGk")}
              </Button>
            </>
          ) : (
            <Button
              color="gold"
              loading={busy}
              onClick={() => runAction(() => postJson(`/api/matches/${queue.forumThreadId}/join`))}
            >
              {t("matches.join")}
            </Button>
          )}
        </Group>
      )}

      {authenticated && picking && mine && (
        <Group gap="xs" mt="xs">
          <Button
            color="gold"
            variant={myTeam === "TEAM_A" ? "filled" : "light"}
            loading={busy}
            onClick={() =>
              runAction(() =>
                postJson(`/api/matches/${queue.forumThreadId}/pick`, { team: "TEAM_A" }),
              )
            }
          >
            {t("matches.pickA")}
          </Button>
          <Button
            color="gold"
            variant={myTeam === "TEAM_B" ? "filled" : "light"}
            loading={busy}
            onClick={() =>
              runAction(() =>
                postJson(`/api/matches/${queue.forumThreadId}/pick`, { team: "TEAM_B" }),
              )
            }
          >
            {t("matches.pickB")}
          </Button>
          {myTeam && (
            <Button
              variant="subtle"
              color="gray"
              loading={busy}
              onClick={() =>
                runAction(() =>
                  postJson(`/api/matches/${queue.forumThreadId}/pick`, { team: null }),
                )
              }
            >
              {t("matches.leaveTeam")}
            </Button>
          )}
        </Group>
      )}
    </Card>
  );
}

function useLiveChampionships() {
  const [data, setData] = useState({ status: "loading", items: [] });
  const refresh = useCallback(() => {
    getJson("/api/championships")
      .then((payload) => setData({ status: "ready", items: payload.championships ?? [] }))
      .catch(() => setData((current) => ({ status: "error", items: current.items })));
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { data, refresh };
}

function ChampionshipsTab({ me }) {
  const { t } = useI18n();
  const { data, refresh } = useLiveChampionships();
  const [filter, setFilter] = useState("all");

  const items = data.items.filter((championship) => {
    if (filter === "active") return championship.state !== "COMPLETED";
    if (filter === "past") return championship.state === "COMPLETED";
    return true;
  });

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" color="gold" mb="md">
          {t("champ.badge")}
        </Badge>
        <Title order={1}>{t("champ.title")}</Title>
        <Text c="dimmed" size="lg" maw={760} mt="sm">
          {t("champ.subtitle")}
        </Text>
      </Box>

      <Group justify="space-between">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          data={[
            { label: t("filter.all"), value: "all" },
            { label: t("filter.active"), value: "active" },
            { label: t("filter.past"), value: "past" },
          ]}
        />
        <Button size="xs" variant="subtle" onClick={refresh}>
          {t("champ.refreshNow")}
        </Button>
      </Group>

      {data.status === "loading" ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : items.length === 0 ? (
        <Card withBorder padding="lg" radius="lg">
          <Text c="dimmed" ta="center">
            {filter === "past" ? t("champ.emptyPast") : t("champ.emptyNow")}
          </Text>
        </Card>
      ) : (
        items.map((championship) => (
          <ChampionshipCard key={championship.id} championship={championship} />
        ))
      )}
    </Stack>
  );
}

/** Situação de um jogo: vencedor, divergência, em andamento ou o horário marcado. */
function MatchSituation({ match }) {
  const { t, lang } = useI18n();
  if (match.winnerClub) {
    return (
      <Badge color="gold" variant="light">
        🏅 {match.winnerClub.name}
      </Badge>
    );
  }
  if (match.state === "RESULT_DISPUTED") {
    return (
      <Badge color="orange" variant="light">
        {t("match.disputed")}
      </Badge>
    );
  }
  if (match.state === "IN_PROGRESS") {
    return (
      <Badge color="blue" variant="light">
        {t("match.inProgress")}
      </Badge>
    );
  }
  return (
    <Text c="dimmed" size="sm">
      {match.scheduledAt ? formatBrasilia(match.scheduledAt, lang) : t("match.tbd")}
    </Text>
  );
}

/** Tabela de jogos (usada na liga e na chave de jogo único legada). */
function ChampionshipMatchTable({ matches }) {
  const { t } = useI18n();
  const slotLabel = useSlotLabel();
  return (
    <Table striped verticalSpacing="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>{t("col.match")}</Table.Th>
          <Table.Th>{t("col.clubsPlural")}</Table.Th>
          <Table.Th ta="right">{t("col.score")}</Table.Th>
          <Table.Th>{t("col.situation")}</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {[...matches].sort(bySlotOrder).map((match) => (
          <Table.Tr key={match.slot}>
            <Table.Td>{slotLabel(match.slot)}</Table.Td>
            <Table.Td>
              <Group gap={6} wrap="nowrap">
                <ClubCrest crestUrl={match.homeClub?.crestUrl} name={match.homeClub?.name} size={18} />
                <Text size="sm" span>
                  {match.homeClub?.name ?? "—"}
                </Text>
                <Text size="sm" span c="dimmed">
                  ×
                </Text>
                <ClubCrest crestUrl={match.awayClub?.crestUrl} name={match.awayClub?.name} size={18} />
                <Text size="sm" span>
                  {match.awayClub?.name ?? "—"}
                </Text>
              </Group>
            </Table.Td>
            <Table.Td ta="right" fw={700}>
              {match.homeScore != null && match.awayScore != null
                ? `${match.homeScore}–${match.awayScore}`
                : "—"}
            </Table.Td>
            <Table.Td>
              <MatchSituation match={match} />
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** Chave de ida e volta: cada confronto mostra os dois jogos e o agregado que decide quem avança. */
function ChampionshipTieList({ matches }) {
  const { t } = useI18n();
  const ties = groupTies(matches);
  return (
    <Stack gap="sm">
      {ties.map(({ tie, firstLeg, secondLeg, outcome }) => (
        <Card key={tie} withBorder radius="md" padding="md">
          <Group justify="space-between" mb="xs">
            <Text fw={700} size="sm">
              {t(`slot.${tie}`)}
            </Text>
            {outcome?.winner && (
              <Badge color="gold" variant="light">
                ➡️ {t("champ.advances")}: {outcome.winner.name}
              </Badge>
            )}
          </Group>
          <Table verticalSpacing="xs">
            <Table.Tbody>
              {[
                [t("champ.leg1"), firstLeg],
                [t("champ.leg2"), secondLeg],
              ]
                .filter(([, leg]) => Boolean(leg))
                .map(([label, leg]) => (
                  <Table.Tr key={leg.slot}>
                    <Table.Td w={90}>
                      <Text c="dimmed" size="sm">
                        {label}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {(leg.homeClub?.name ?? "—") + " × " + (leg.awayClub?.name ?? "—")}
                    </Table.Td>
                    <Table.Td ta="right" fw={700} w={70}>
                      {leg.homeScore != null && leg.awayScore != null
                        ? `${leg.homeScore}–${leg.awayScore}`
                        : "—"}
                    </Table.Td>
                    <Table.Td w={180}>
                      <MatchSituation match={leg} />
                    </Table.Td>
                  </Table.Tr>
                ))}
            </Table.Tbody>
          </Table>
          {outcome && (
            <Text c="dimmed" size="sm" mt="xs">
              {outcome.homeAggregate != null
                ? `${t("champ.aggregate")}: ${firstLeg.homeClub?.name ?? "—"} ${outcome.homeAggregate}–${outcome.awayAggregate} ${firstLeg.awayClub?.name ?? "—"} · `
                : ""}
              {t(`champ.tiebreak.${outcome.tiebreak}`)}
            </Text>
          )}
        </Card>
      ))}
    </Stack>
  );
}

/** Tabela de classificação da liga, já ordenada e calculada pelo servidor. */
function ChampionshipStandings({ standings }) {
  const { t } = useI18n();
  return (
    <Table striped verticalSpacing="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th w={60}>{t("col.pos")}</Table.Th>
          <Table.Th>{t("col.club")}</Table.Th>
          <Table.Th ta="right">{t("col.played")}</Table.Th>
          <Table.Th ta="right">{t("col.wins")}</Table.Th>
          <Table.Th ta="right">{t("col.losses")}</Table.Th>
          <Table.Th ta="right">{t("col.goalDiff")}</Table.Th>
          <Table.Th ta="right">{t("col.points")}</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {standings.map((row, index) => (
          <Table.Tr key={row.clubId}>
            <Table.Td fw={index === 0 ? 700 : 400}>{index + 1}</Table.Td>
            <Table.Td fw={index === 0 ? 700 : 400}>
              <Group gap={6} wrap="nowrap">
                <ClubCrest crestUrl={row.club?.crestUrl} name={row.club?.name} size={20} />
                <span>{row.club?.name ?? "—"}</span>
              </Group>
            </Table.Td>
            <Table.Td ta="right">{row.played}</Table.Td>
            <Table.Td ta="right">{row.wins}</Table.Td>
            <Table.Td ta="right">{row.losses}</Table.Td>
            <Table.Td ta="right">{row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}</Table.Td>
            <Table.Td ta="right" fw={700}>
              {row.points}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function ChampionshipCard({ championship }) {
  const { t } = useI18n();
  const format = championship.format ?? "KNOCKOUT";
  // Item 7 (2.2.1): o HÍBRIDO exibe a CLASSIFICAÇÃO (fase de liga) e, quando o mata-mata é montado,
  // TAMBÉM o chaveamento. Os jogos de liga têm slot RxMy; os do mata-mata, não.
  const isLeagueSlot = (slot) => /^R\d+M\d+$/.test(slot);
  const leagueMatches = championship.matches.filter((match) => isLeagueSlot(match.slot));
  const knockoutMatches = championship.matches.filter((match) => !isLeagueSlot(match.slot));
  const showStandings =
    format === "ROUND_ROBIN" || (format === "HYBRID" && leagueMatches.length > 0);
  // A chave de ida e volta se reconhece pelos slots de volta ("...V"); sem eles é a chave legada.
  const isTwoLegged = knockoutMatches.some((match) => match.slot !== tieOf(match.slot));
  const showBracket = knockoutMatches.length > 0 && format !== "ROUND_ROBIN" && isTwoLegged;
  return (
    <Card withBorder padding="lg" radius="lg">
      <Group justify="space-between" mb="md">
        <Box>
          <Title order={3} size="h4">
            {championship.name ? championship.name + " · " : ""}
            {LANGUAGE_LABELS[championship.language] ?? championship.language} ·{" "}
            {championship.teamSize}v{championship.teamSize}
          </Title>
          <Text c="dimmed" size="sm">
            {t(`format.${format}`)} · {t(`state.${championship.state}`)} ·{" "}
            {t("champ.clubsCount", { n: championship.approvedClubs.length })}
          </Text>
        </Box>
        {championship.championClub && (
          <Badge color="gold" size="lg" variant="filled">
            🏆 {championship.championClub.name}
          </Badge>
        )}
      </Group>
      {championship.prize ? (
        <Text size="sm" mb="sm">
          🎁 {t("champ.prize")}: <b>{championship.prize}</b>
        </Text>
      ) : null}
      {championship.matches.length === 0 ? (
        <Text c="dimmed" size="sm">
          {t("champ.confirmedClubs")}
          {championship.approvedClubs
            .map((club) => club?.name)
            .filter(Boolean)
            .join(", ") || t("champ.awaitingEntries")}
          .
        </Text>
      ) : (
        <Stack gap="md">
          {showStandings ? (
            <Box>
              <Text fw={600} size="sm" mb="xs">
                {t("champ.standings")}
              </Text>
              <ChampionshipStandings standings={championship.standings ?? []} />
            </Box>
          ) : null}
          {showBracket ? (
            <ChampionshipTieList matches={knockoutMatches} />
          ) : showStandings ? (
            <ChampionshipMatchTable matches={leagueMatches} />
          ) : (
            <ChampionshipMatchTable matches={championship.matches} />
          )}
        </Stack>
      )}
    </Card>
  );
}

// Aba de administração no site (item 17, 2.2.1): só aparece para o cargo ADMIN (gate no App e nas
// rotas /api/admin). Ferramentas de moderação: ajustar MMR de jogador, ajustar pontos de clube e ver
// aprovações pendentes. Escrita em inglês (pedido do projeto).
function AdminTab() {
  const [mmrUser, setMmrUser] = useState("");
  const [mmrAmount, setMmrAmount] = useState("");
  const [mmrReason, setMmrReason] = useState("");
  const [mmrMsg, setMmrMsg] = useState(null);
  const [clubs, setClubs] = useState([]);
  const [clubId, setClubId] = useState(null);
  const [pointsAmount, setPointsAmount] = useState("");
  const [pointsMsg, setPointsMsg] = useState(null);
  const [pending, setPending] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getJson("/api/clubs")
      .then((data) => setClubs(data.clubs ?? []))
      .catch(() => {});
    getJson("/api/admin/pending")
      .then((data) => setPending(data.pending ?? []))
      .catch(() => {});
  }, []);

  const adjustMmr = async () => {
    setBusy(true);
    setMmrMsg(null);
    try {
      const res = await postJson("/api/admin/mmr", {
        discordUserId: mmrUser.trim(),
        amount: Number.parseInt(mmrAmount, 10),
        reason: mmrReason.trim(),
      });
      setMmrMsg({ ok: true, text: `Done. New MMR: ${res.mmr ?? "updated"}.` });
    } catch (error) {
      setMmrMsg({ ok: false, text: error instanceof Error ? error.message : "Failed." });
    } finally {
      setBusy(false);
    }
  };

  const adjustPoints = async () => {
    setBusy(true);
    setPointsMsg(null);
    try {
      const res = await postJson("/api/admin/club-points", {
        clubId,
        amount: Number.parseInt(pointsAmount, 10),
      });
      setPointsMsg({ ok: true, text: `Done. New points: ${res.clubPoints ?? "updated"}.` });
    } catch (error) {
      setPointsMsg({ ok: false, text: error instanceof Error ? error.message : "Failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="lg">
      <Box className="hero">
        <Badge variant="light" mb="md">
          ADMIN
        </Badge>
        <Title order={1}>Admin Panel</Title>
        <Text c="dimmed" size="lg" mt="sm">
          Moderation tools. Only the ADMIN role can see this tab.
        </Text>
      </Box>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Card withBorder padding="lg" radius="lg">
          <Text fw={700} mb="sm" className="sporty-title">
            Adjust Player MMR
          </Text>
          <Stack gap="sm">
            <TextInput
              label="Player Discord ID"
              placeholder="123456789012345678"
              value={mmrUser}
              onChange={(event) => setMmrUser(event.currentTarget.value)}
            />
            <TextInput
              label="Amount (e.g. 50 or -30)"
              value={mmrAmount}
              onChange={(event) => setMmrAmount(event.currentTarget.value)}
            />
            <TextInput
              label="Reason (optional)"
              value={mmrReason}
              onChange={(event) => setMmrReason(event.currentTarget.value)}
            />
            <Button onClick={adjustMmr} loading={busy} color="gold">
              Apply MMR
            </Button>
            {mmrMsg ? (
              <Text size="sm" c={mmrMsg.ok ? "green" : "red"}>
                {mmrMsg.text}
              </Text>
            ) : null}
          </Stack>
        </Card>

        <Card withBorder padding="lg" radius="lg">
          <Text fw={700} mb="sm" className="sporty-title">
            Adjust Club Points
          </Text>
          <Stack gap="sm">
            <Select
              label="Club"
              placeholder="Select a club"
              searchable
              data={clubs.map((club) => ({ value: club.id, label: club.name }))}
              value={clubId}
              onChange={setClubId}
            />
            <TextInput
              label="Amount (e.g. 10 or -5)"
              value={pointsAmount}
              onChange={(event) => setPointsAmount(event.currentTarget.value)}
            />
            <Button onClick={adjustPoints} loading={busy} color="gold" disabled={!clubId}>
              Apply Points
            </Button>
            {pointsMsg ? (
              <Text size="sm" c={pointsMsg.ok ? "green" : "red"}>
                {pointsMsg.text}
              </Text>
            ) : null}
          </Stack>
        </Card>
      </SimpleGrid>

      <Card withBorder padding="lg" radius="lg">
        <Text fw={700} mb="sm" className="sporty-title">
          Pending Team Approvals
        </Text>
        {pending.length === 0 ? (
          <Text c="dimmed" size="sm">
            No pending approvals.
          </Text>
        ) : (
          <Stack gap={4}>
            {pending.map((request) => (
              <Text key={request.id} size="sm">
                • {request.name ?? "Unnamed club"}
                {request.threadId ? ` — topic ${request.threadId}` : ""}
              </Text>
            ))}
            <Text c="dimmed" size="xs" mt="xs">
              Approve or reject each request inside its Discord creation topic.
            </Text>
          </Stack>
        )}
      </Card>
    </Stack>
  );
}

function OrganizerPanel({ onChange }) {
  const { t } = useI18n();
  const [managed, setManaged] = useState({ status: "loading", items: [] });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState("EN");
  const [teamSize, setTeamSize] = useState("5");
  const [format, setFormat] = useState("KNOCKOUT");
  const [name, setName] = useState("");
  const [prize, setPrize] = useState("");

  const refresh = useCallback(() => {
    getJson("/api/manage/championships")
      .then((payload) => setManaged({ status: "ready", items: payload.championships ?? [] }))
      .catch(() => setManaged({ status: "error", items: [] }));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      refresh();
      onChange();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      withBorder
      padding="lg"
      radius="lg"
      style={{ borderColor: "var(--mantine-color-yellow-8)" }}
    >
      <Group justify="space-between" mb="md">
        <Title order={3} size="h4">
          {t("org.title")}
        </Title>
        <Button size="xs" variant="subtle" onClick={refresh}>
          {t("org.reload")}
        </Button>
      </Group>
      {error && (
        <Alert color="red" mb="md" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Card withBorder radius="md" mb="md" padding="md">
        <Text fw={600} mb="xs">
          {t("org.createTitle")}
        </Text>
        <Group align="flex-end">
          <Select
            label={t("org.fieldLanguage")}
            value={language}
            onChange={(value) => setLanguage(value ?? "EN")}
            data={[
              { value: "EN", label: "English (EN)" },
              { value: "ES_BR", label: "ES - BR" },
              { value: "EU", label: "🇪🇺 EU" },
            ]}
            w={160}
          />
          <Select
            label={t("org.fieldMode")}
            value={teamSize}
            onChange={(value) => setTeamSize(value ?? "5")}
            data={[
              { value: "5", label: "5v5" },
              { value: "6", label: "6v6" },
            ]}
            w={120}
          />
          {/* Formato (2.0.0): mata-mata de ida e volta (8 clubes, 14 partidas) ou liga de pontos
              corridos (até 16 clubes, todos contra todos ida e volta). */}
          <Select
            label={t("org.fieldFormat")}
            value={format}
            onChange={(value) => setFormat(value ?? "KNOCKOUT")}
            data={[
              { value: "KNOCKOUT", label: t("format.KNOCKOUT") },
              { value: "ROUND_ROBIN", label: t("format.ROUND_ROBIN") },
              { value: "HYBRID", label: t("format.HYBRID") },
            ]}
            w={220}
          />
          <TextInput
            label={t("org.fieldName")}
            placeholder={t("org.fieldNamePlaceholder")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            maxLength={60}
            w={200}
          />
          <TextInput
            label={t("org.fieldPrize")}
            placeholder={t("org.fieldPrizePlaceholder")}
            value={prize}
            onChange={(event) => setPrize(event.currentTarget.value)}
            maxLength={120}
            w={200}
          />
          <Button
            color="green"
            loading={busy}
            onClick={() =>
              run(async () => {
                await postJson("/api/championships", {
                  language,
                  teamSize: Number(teamSize),
                  format,
                  name: name.trim() || null,
                  prize: prize.trim() || null,
                });
                setName("");
                setPrize("");
              })
            }
          >
            {t("org.create")}
          </Button>
        </Group>
      </Card>

      {managed.status === "loading" ? (
        <Center py="md">
          <Loader size="sm" />
        </Center>
      ) : managed.items.length === 0 ? (
        <Text c="dimmed" size="sm">
          {t("org.empty")}
        </Text>
      ) : (
        <Stack gap="md">
          {managed.items.map((championship) => (
            <ManageChampionship
              key={championship.id}
              championship={championship}
              run={run}
              busy={busy}
            />
          ))}
        </Stack>
      )}
    </Card>
  );
}

function ManageChampionship({ championship, run, busy }) {
  const { t } = useI18n();
  const [matchPage, setMatchPage] = useState(0);
  const pending = championship.entries.filter((entry) => entry.status === "PENDING");
  const approved = championship.entries.filter((entry) => entry.status === "APPROVED");
  const hasBracket = championship.matches.length > 0;

  return (
    <Card withBorder radius="md" padding="md">
      <Group justify="space-between" mb="sm">
        <Text fw={700}>
          {championship.name ? championship.name + " · " : ""}
          {LANGUAGE_LABELS[championship.language] ?? championship.language} ·{" "}
          {championship.teamSize}v{championship.teamSize}
        </Text>
        <Group gap="xs">
          <Badge variant="light">{t(`format.${championship.format ?? "KNOCKOUT"}`)}</Badge>
          <Badge>{t(`state.${championship.state}`)}</Badge>
          <Button
            size="xs"
            color="red"
            variant="light"
            loading={busy}
            onClick={() => run(() => postJson(`/api/championships/${championship.id}/cancel`))}
          >
            {t("manage.cancel")}
          </Button>
        </Group>
      </Group>

      {championship.state === "ENROLLING" && (
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            {t("manage.approvedCount", { n: approved.length })}
          </Text>
          {pending.length === 0 ? (
            <Text size="sm" c="dimmed">
              {t("manage.noPending")}
            </Text>
          ) : (
            pending.map((entry) => (
              <Group key={entry.id} justify="space-between">
                <Group gap={6} wrap="nowrap">
                  <ClubCrest crestUrl={entry.club?.crestUrl} name={entry.club?.name} size={20} />
                  <Text size="sm">{entry.club?.name ?? t("club.fallback")}</Text>
                </Group>
                <Group gap="xs">
                  <Button
                    size="xs"
                    color="green"
                    loading={busy}
                    onClick={() =>
                      run(() =>
                        postJson(
                          `/api/championships/${championship.id}/entries/${entry.id}/decision`,
                          {
                            approve: true,
                          },
                        ),
                      )
                    }
                  >
                    {t("manage.approve")}
                  </Button>
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    loading={busy}
                    onClick={() =>
                      run(() =>
                        postJson(
                          `/api/championships/${championship.id}/entries/${entry.id}/decision`,
                          {
                            approve: false,
                          },
                        ),
                      )
                    }
                  >
                    {t("manage.reject")}
                  </Button>
                </Group>
              </Group>
            ))
          )}
          {approved.length > 0 &&
            approved.map((entry) => (
              <Group key={entry.id} justify="space-between">
                <Group gap={6} wrap="nowrap">
                  <ClubCrest crestUrl={entry.club?.crestUrl} name={entry.club?.name} size={20} />
                  <Text size="sm">{entry.club?.name ?? t("club.fallback")}</Text>
                </Group>
                <Button
                  size="xs"
                  color="red"
                  variant="light"
                  loading={busy}
                  onClick={() =>
                    run(() =>
                      postJson(
                        `/api/championships/${championship.id}/entries/${entry.clubId}/withdraw`,
                      ),
                    )
                  }
                >
                  {t("manage.remove")}
                </Button>
              </Group>
            ))}
          {championship.enrollableClubs?.length > 0 && (
            <EnrollClub championship={championship} run={run} busy={busy} />
          )}
        </Stack>
      )}

      {championship.state === "SCHEDULING" && !hasBracket && (
        <Button
          color="green"
          loading={busy}
          onClick={() => run(() => postJson(`/api/championships/${championship.id}/bracket`))}
        >
          {t("manage.drawBracket")}
        </Button>
      )}

      {championship.state === "SCHEDULING" && hasBracket && (
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            {t("manage.scheduleHint")}
          </Text>
          {championship.matches.map((match) => (
            <ScheduleRow key={match.id} match={match} run={run} busy={busy} />
          ))}
          <Button
            color="green"
            loading={busy}
            onClick={() => run(() => postJson(`/api/championships/${championship.id}/publish`))}
          >
            {t("manage.publish")}
          </Button>
        </Stack>
      )}

      {championship.state === "IN_PROGRESS" &&
        (championship.format ?? "KNOCKOUT") === "HYBRID" &&
        championship.matches.length > 0 &&
        championship.matches.every((match) => /^R\d+M\d+$/.test(match.slot)) &&
        championship.matches.every(
          (match) => match.state === "COMPLETED" || match.state === "WALKOVER",
        ) && (
          <Button
            color="green"
            mb="sm"
            loading={busy}
            onClick={() => run(() => postJson(`/api/championships/${championship.id}/advance`))}
          >
            Iniciar quartas de final (8 primeiros)
          </Button>
        )}
      {championship.state === "IN_PROGRESS" &&
        (() => {
          // O organizador escolhe LIVREMENTE o próximo confronto (sem ordem fixa). Mostramos TODOS os
          // jogos — os A JOGAR com controles (primeiro) e os JÁ JOGADOS marcados (✅ + placar) — com um
          // contador de progresso, para o painel refletir sempre o estado atual do campeonato.
          const all = championship.matches;
          const isPlayed = (m) => m.state === "COMPLETED" || m.state === "WALKOVER";
          const playedCount = all.filter(isPlayed).length;
          const ordered = [...all].sort((a, b) => {
            const pa = isPlayed(a) ? 1 : 0;
            const pb = isPlayed(b) ? 1 : 0;
            if (pa !== pb) return pa - pb; // os A JOGAR vêm primeiro
            if (pa === 1) {
              // JOGADOS: mais recentes primeiro (pela hora em que o resultado foi aplicado).
              const ta = a.resultAppliedAt ? Date.parse(a.resultAppliedAt) : 0;
              const tb = b.resultAppliedAt ? Date.parse(b.resultAppliedAt) : 0;
              return tb - ta || a.slot.localeCompare(b.slot);
            }
            return a.slot.localeCompare(b.slot); // a jogar: ordem estável por slot
          });
          const pageSize = 12;
          const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
          const page = Math.min(matchPage, pageCount - 1);
          const shown = ordered.slice(page * pageSize, page * pageSize + pageSize);
          return (
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap">
                <Text size="sm" c="dimmed">
                  ✅ {playedCount}/{all.length} jogados · escolha o próximo confronto (qualquer ordem)
                  {pageCount > 1 ? ` · pág. ${page + 1}/${pageCount}` : ""}
                </Text>
                {pageCount > 1 ? (
                  <Group gap="xs">
                    <Button
                      size="xs"
                      variant="light"
                      onClick={() => setMatchPage((p) => (p - 1 + pageCount) % pageCount)}
                    >
                      ◀ Anteriores
                    </Button>
                    <Button
                      size="xs"
                      variant="light"
                      onClick={() => setMatchPage((p) => (p + 1) % pageCount)}
                    >
                      Próximos ▶
                    </Button>
                  </Group>
                ) : null}
              </Group>
              {shown.map((match) =>
                isPlayed(match) ? (
                  <PlayedMatchRow key={match.id} match={match} />
                ) : (
                  <MatchControls key={match.id} match={match} run={run} busy={busy} />
                ),
              )}
            </Stack>
          );
        })()}
    </Card>
  );
}

// Inscrição direta de um clube pelo organizador (só aparece quando há clubes elegíveis). Mantém o
// seu próprio estado de seleção para que cada campeonato tenha o seu, sem vazar para o pai.
function EnrollClub({ championship, run, busy }) {
  const { t } = useI18n();
  const [clubId, setClubId] = useState(null);
  return (
    <Group gap="xs" align="flex-end">
      <Select
        label={t("manage.enrollLabel")}
        placeholder={t("manage.enrollPlaceholder")}
        searchable
        value={clubId}
        onChange={setClubId}
        data={championship.enrollableClubs.map((club) => ({ value: club.id, label: club.name }))}
        w={220}
        size="xs"
      />
      <Button
        size="xs"
        color="green"
        loading={busy}
        disabled={!clubId}
        onClick={() =>
          run(async () => {
            await postJson(`/api/championships/${championship.id}/entries`, { clubId });
            setClubId(null);
          })
        }
      >
        {t("manage.enroll")}
      </Button>
    </Group>
  );
}

// Confronto já JOGADO (item 2.2.1): linha compacta e somente-leitura, para o organizador ver, no
// mesmo painel, o que já aconteceu — placar, vencedor e o selo ✅ Jogado. Mantém a guia sempre atual.
function PlayedMatchRow({ match }) {
  const { t } = useI18n();
  const slotLabel = useSlotLabel();
  const walkover = match.state === "WALKOVER";
  const score =
    match.homeScore != null && match.awayScore != null
      ? `${match.homeScore}–${match.awayScore}`
      : walkover
        ? "W.O."
        : "—";
  return (
    <Card withBorder radius="sm" padding="xs" style={{ opacity: 0.85 }}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Text size="sm">
          <Text span c="dimmed">
            {slotLabel(match.slot)}
          </Text>{" "}
          {match.homeClub?.name ?? "—"} <b>{score}</b> {match.awayClub?.name ?? "—"}
        </Text>
        <Group gap="xs">
          {match.winnerClub ? (
            <Badge size="sm" color="gold" variant="light">
              🏅 {match.winnerClub.name}
            </Badge>
          ) : null}
          <Badge size="sm" color="green" variant="light">
            ✅ {t("match.played")}
          </Badge>
        </Group>
      </Group>
    </Card>
  );
}

function ScheduleRow({ match, run, busy }) {
  const { t, lang } = useI18n();
  const slotLabel = useSlotLabel();
  const [value, setValue] = useState("");
  return (
    <Group gap="xs" align="flex-end">
      <Text size="sm" w={160}>
        {slotLabel(match.slot)}
      </Text>
      <TextInput
        placeholder="2026-08-15 20:00"
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        w={180}
      />
      <Button
        size="xs"
        loading={busy}
        onClick={() => {
          const iso = brasiliaToIso(value);
          if (!iso) return;
          run(() => postJson(`/api/matches/${match.id}/schedule`, { scheduledAt: iso }));
        }}
      >
        {t("schedule.save")}
      </Button>
      {match.scheduledAt && (
        <Text size="xs" c="dimmed">
          {formatBrasilia(match.scheduledAt, lang)}
        </Text>
      )}
    </Group>
  );
}

function MatchControls({ match, run, busy }) {
  const { t } = useI18n();
  const slotLabel = useSlotLabel();
  const [winner, setWinner] = useState(match.homeClub?.id ?? "");
  const [home, setHome] = useState(0);
  const [away, setAway] = useState(0);
  const [decision, setDecision] = useState("REGULATION");
  const clubOptions = [match.homeClub, match.awayClub].filter(Boolean).map((club) => ({
    value: club.id,
    label: club.name,
  }));

  return (
    <Card withBorder radius="sm" padding="sm">
      <Group justify="space-between" mb="xs">
        <Text size="sm" fw={600}>
          {slotLabel(match.slot)}: {match.homeClub?.name ?? "—"} × {match.awayClub?.name ?? "—"}
        </Text>
        <Badge size="sm" variant="light">
          {match.state}
        </Badge>
      </Group>
      <Group gap="xs" mb="xs">
        {match.state === "SCHEDULED" && (
          <Button
            size="xs"
            loading={busy}
            onClick={() => run(() => postJson(`/api/matches/${match.id}/checkin`))}
          >
            {t("match.openCheckin")}
          </Button>
        )}
        <Button
          size="xs"
          variant="light"
          loading={busy}
          onClick={() => run(() => postJson(`/api/matches/${match.id}/room`))}
        >
          {t("match.genRoom")}
        </Button>
        {match.homeClub && (
          <Button
            size="xs"
            color="red"
            variant="subtle"
            loading={busy}
            onClick={() =>
              run(() =>
                postJson(`/api/matches/${match.id}/walkover`, {
                  advancingClubId: match.homeClub.id,
                }),
              )
            }
          >
            {t("match.wo", { club: match.homeClub.name })}
          </Button>
        )}
        {match.awayClub && (
          <Button
            size="xs"
            color="red"
            variant="subtle"
            loading={busy}
            onClick={() =>
              run(() =>
                postJson(`/api/matches/${match.id}/walkover`, {
                  advancingClubId: match.awayClub.id,
                }),
              )
            }
          >
            {t("match.wo", { club: match.awayClub.name })}
          </Button>
        )}
      </Group>
      <Group gap="xs" align="flex-end">
        <Select
          label={t("match.winner")}
          value={winner}
          onChange={(value) => setWinner(value ?? "")}
          data={clubOptions}
          w={150}
          size="xs"
        />
        <NumberInput
          label={t("match.home")}
          value={home}
          onChange={setHome}
          min={0}
          w={90}
          size="xs"
        />
        <NumberInput
          label={t("match.away")}
          value={away}
          onChange={setAway}
          min={0}
          w={90}
          size="xs"
        />
        <Select
          label={t("match.decision")}
          value={decision}
          onChange={(value) => setDecision(value ?? "REGULATION")}
          data={[
            { value: "REGULATION", label: t("decision.REGULATION") },
            { value: "GOLDEN_GOAL", label: t("decision.GOLDEN_GOAL") },
            { value: "PENALTIES", label: t("decision.PENALTIES") },
          ]}
          w={130}
          size="xs"
        />
        <Button
          size="xs"
          color="green"
          loading={busy}
          disabled={!winner}
          onClick={() =>
            run(() =>
              postJson(`/api/matches/${match.id}/result`, {
                winnerClubId: winner,
                homeScore: Number(home),
                awayScore: Number(away),
                decisionType: decision,
              }),
            )
          }
        >
          {t("match.submitResult")}
        </Button>
      </Group>
    </Card>
  );
}
