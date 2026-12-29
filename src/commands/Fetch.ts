// this cmd is vibecoded due to me not knowing api 

import {
  ChatInputCommandInteraction,
  Colors,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SlashCommandBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";

type RobloxUser = {
  id: number;
  name: string;
  displayName: string;
  description: string;
  created: string;
  isBanned: boolean;
};

class RobloxApiError extends Error {
  constructor(readonly status: number) {
    super(`Roblox API returned HTTP ${status}.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function fetchRobloxApi(
  url: string,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });

  if (!response.ok) {
    throw new RobloxApiError(response.status);
  }

  return response.json() as Promise<unknown>;
}

async function findRobloxUserId(input: string): Promise<number | null> {
  if (/^\d+$/.test(input)) {
    const id = Number(input);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  const result = await fetchRobloxApi(
    "https://users.roblox.com/v1/usernames/users",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernames: [input], excludeBannedUsers: false }),
    },
  );
  if (!isRecord(result) || !Array.isArray(result.data)) {
    throw new Error("Roblox returned an unexpected username lookup response.");
  }

  const match = result.data[0];
  if (!isRecord(match) || typeof match.id !== "number") {
    return null;
  }
  return match.id;
}

function parseRobloxUser(value: unknown): RobloxUser {
  if (
    !isRecord(value) ||
    typeof value.id !== "number" ||
    typeof value.name !== "string" ||
    typeof value.displayName !== "string" ||
    typeof value.created !== "string" ||
    typeof value.isBanned !== "boolean" ||
    (value.description !== undefined &&
      value.description !== null &&
      typeof value.description !== "string")
  ) {
    throw new Error("Roblox returned an unexpected user profile response.");
  }

  return {
    id: value.id,
    name: value.name,
    displayName: value.displayName,
    description:
      typeof value.description === "string" ? value.description : "",
    created: value.created,
    isBanned: value.isBanned,
  };
}

function escapeDiscordText(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/([\\`*_{}\[\]()#+\-.!|>~])/g, "\\$1")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@/g, "@\u200B");
}

export const data = new SlashCommandBuilder()
  .setName("user-fetch")
  .setDescription("Fetches a Roblox user profile")
  .addStringOption((option) =>
    option
      .setName("user")
      .setDescription("Roblox username or user ID")
      .setRequired(true)
      .setMaxLength(20),
  );

export async function execute(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  await interaction.deferReply();

  const input = interaction.options.getString("user", true).trim();
  if (!input) {
    await interaction.editReply("Enter a Roblox username or user ID.");
    return;
  }

  try {
    const userId = await findRobloxUserId(input);
    if (userId === null) {
      await interaction.editReply(
        "No Roblox user was found with that username or ID.",
      );
      return;
    }

    const user = parseRobloxUser(
      await fetchRobloxApi(`https://users.roblox.com/v1/users/${userId}`),
    );

    let avatarUrl: string | null = null;
    try {
      const thumbnailResponse = await fetchRobloxApi(
        `https://thumbnails.roblox.com/v1/users/avatar?userIds=${user.id}&size=420x420&format=Png&isCircular=false`,
      );
      if (
        isRecord(thumbnailResponse) &&
        Array.isArray(thumbnailResponse.data) &&
        isRecord(thumbnailResponse.data[0]) &&
        typeof thumbnailResponse.data[0].imageUrl === "string"
      ) {
        const url = new URL(thumbnailResponse.data[0].imageUrl);
        if (url.protocol === "https:") {
          avatarUrl = url.toString();
        }
      }
    } catch (error) {
      console.error("Roblox avatar lookup failed:", error);
    }

    const description = user.description.trim()
      ? escapeDiscordText(user.description).slice(0, 1000)
      : "No description provided.";
    const profileUrl = `https://www.roblox.com/users/${user.id}/profile`;
    const profileSection = new SectionBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `# ${escapeDiscordText(user.displayName)} (@${escapeDiscordText(user.name)})\n[View Roblox profile](${profileUrl})`,
        ),
      );
    if (avatarUrl) {
      profileSection.setThumbnailAccessory(
        new ThumbnailBuilder().setURL(avatarUrl),
      );
    }

    const container = new ContainerBuilder()
      .setAccentColor(user.isBanned ? Colors.Red : Colors.Blue)
      .addSectionComponents(profileSection)
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `**User ID:** ${user.id}\n**Joined:** ${user.created.slice(0, 10)}\n**Banned:** ${user.isBanned ? "Yes" : "No"}\n\n**About**\n${description}`,
        ),
      );

    await interaction.editReply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("Roblox user lookup failed:", error);
    const message =
      error instanceof RobloxApiError && error.status === 404
        ? "No Roblox user was found with that username or ID."
        : "Could not fetch that Roblox user. Please try again later.";
    await interaction.editReply(message);
  }
}
