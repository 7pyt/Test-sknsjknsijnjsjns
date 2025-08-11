/**
 * Bot Discord pour échange PayPal <-> Litecoin
 * - Comments in French
 * - All bot messages in English
 *
 * BEFORE RUN:
 *  - run `npm install`
 *  - set env TOKEN or replace process.env.TOKEN with your token (NOT recommended)
 *  - replace MAIN_CHANNEL_ID with the channel id where the initial embed must be posted
 */

const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, PermissionsBitField } = require('discord.js');
const { nanoid } = require('nanoid');

// --------- CONFIG (remplace MAIN_CHANNEL_ID par ton salon) ----------
const MAIN_CHANNEL_ID = '1403373689030049823'; // <-- REPLACE this with the channel ID for the first embed
const STAFF_ROLE_ID = '1403137223355928718';      // fourni par toi
const LOG_CHANNEL_ID = '1403472227676192849';     // fourni par toi
const DATA_FILE = path.join(__dirname, 'transactions.json');
// -------------------------------------------------------------------

// Utility: ensure data file exists
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify([] , null, 2));

// create client
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel]
});

// helper: read/write transactions
function readTransactions() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw || '[]');
  } catch (e) {
    console.error('Error reading transactions:', e);
    return [];
  }
}
function writeTransactions(arr) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(arr, null, 2));
}

// helper: format money with 2 decimals
function fmt(amount) {
  return Number(amount).toFixed(2);
}

// helper: generate short id
function genTXId() {
  return nanoid(10).toUpperCase();
}

function calculateFee(amount) {
  let rate = 0.06; // par défaut
  if (amount < 10) {
    rate = 0.07; // 7%
  } else if (amount <= 20) {
    rate = 0.065; // 6,5%
  } else if (amount >= 50) {
    rate = 0.06; // 6%
  }
  return +(amount * rate);
}


// Build main embed (stylish)
function buildMainEmbed() {
  return new EmbedBuilder()
   .setImage('https://cdn.discordapp.com/attachments/1403341775937998848/1403465414343786676/Capture_decran_2025-08-08_153503.png?ex=6897a685&is=68965505&hm=3222c6a671e55831bb5126abda98515a39af35c14d7a982ca9aeb6a8a46384d1&')
   .setTitle('🔁 Reliable & Fast Exchange Service')
   .setDescription(
      '**We are a reliable and fast exchange service**\n' +
      'We can exchange **PayPal ↔ Litecoin** securely. Follow the steps by clicking **Exchange** below.\n\n' +
      '*Supported currencies: EUR (Euro), USD (US Dollar)*\n'
    )
    .setColor(0x000000)
    .setFooter({ text: 'Fast | Secure | Private' });
}

// ready
client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  // Register a basic slash command for /history programmatically (guild command fallback)
  // NOTE: For production, register globally or via separate deploy script. This is simple runtime registration to single guilds the bot is in.
  try {
    const data = [{
      name: 'history',
      description: 'Show exchange history for a user ID',
      options: [
        {
          name: 'id',
          type: 3, // STRING
          description: 'The user ID to query',
          required: true
        }
      ]
    }];
    // register for each guild the bot is in (quick method)
    for (const [guildId, guild] of client.guilds.cache) {
      try {
        await guild.commands.set(data);
        console.log(`Registered /history for guild ${guildId}`);
      } catch (err) {
        console.error('Failed to register commands for guild', guildId, err);
      }
    }
  } catch (err) {
    console.error('Slash command registration failed:', err);
  }

  // send main embed to main channel if ID set
  if (MAIN_CHANNEL_ID && MAIN_CHANNEL_ID !== 'PUT_MAIN_CHANNEL_ID_HERE') {
    const ch = await client.channels.fetch(MAIN_CHANNEL_ID).catch(() => null);
    if (ch && ch.isTextBased()) {
      const embed = buildMainEmbed();
      const btn = new ButtonBuilder()
        .setCustomId('start_exchange')
        .setLabel('Exchange')
        .setStyle(ButtonStyle.Primary)
        .setEmoji({ id: '1403349368752570450' });

      const row = new ActionRowBuilder().addComponents(btn);
      await ch.send({ embeds: [embed], components: [row] }).catch(console.error);
      console.log('Main embed sent.');
    } else {
      console.warn('MAIN_CHANNEL_ID invalid or channel not text-based.');
    }
  } else {
    console.warn('Please set MAIN_CHANNEL_ID in the file to send the initial embed automatically.');
  }
});

// interaction handling
client.on('interactionCreate', async interaction => {
  // ---------- Slash command /history ----------
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'history') {
      const targetId = interaction.options.getString('id', true);
      // permission: allow anyone to query history, but you can restrict if needed
      const all = readTransactions();
      const userTx = all.filter(t => t.userId === targetId);
      if (userTx.length === 0) {
        await interaction.reply({ content: `No transactions found for ID \`${targetId}\`.`, ephemeral: true });
        return;
      }
      // build a summary embed
      const embed = new EmbedBuilder()
        .setTitle(`Transaction history for ${targetId}`)
        .setColor(0x000000)
        .setDescription(`Found **${userTx.length}** transaction(s).`);
      for (const t of userTx.slice(-10).reverse()) {
        embed.addFields({
          name: `ID: ${t.txId} • ${t.mode} • ${t.currency}`,
          value: `Amount: **${fmt(t.amount)}** • Fee: **${fmt(t.fee)}** • Received: **${fmt(t.received)}**\nDate: <t:${Math.floor(new Date(t.timestamp).getTime()/1000)}:f>\nStaff: ${t.staffId ?? 'N/A'}`,
          inline: false
        });
      }
      await interaction.reply({ embeds: [embed], ephemeral: true });
    }
    return;
  }

  // ---------- Button: start_exchange ----------
  if (interaction.isButton() && interaction.customId === 'start_exchange') {
    // initial ephemeral embed with select for exchange mode
    const embed = new EmbedBuilder()
      .setTitle('Please select the exchange mode')
      .setDescription('Choose **PayPal to Litecoin** or **Litecoin to PayPal** or **Bitecoin to PayPal**')
      .setColor(0x000000);

    const select = new StringSelectMenuBuilder()
      .setCustomId(`select_mode|${interaction.user.id}`)
      .setPlaceholder('Select exchange mode')
      .addOptions([
        { label: 'PayPal Balance', value: 'pp_to_ltc', description: 'Exchange PayPal to Litecoin', emoji: { id: '1403349203652055224' } },
        { label: 'Litecoin', value: 'ltc_to_pp', description: 'Exchange Litecoin to PayPal', emoji: { id: '1403349258719068301' } },
        { label: 'Bitecoin', value: 'btc_to_pp', description: 'Exchange Bitecoin to PayPal', emoji: { id: '1403349092981145761' } }
      ]);

    const row = new ActionRowBuilder().addComponents(select);
    await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
    return;
  }

  // ---------- Select: select_mode ----------
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_mode')) {
    const parts = interaction.customId.split('|');
    const initiatorId = parts[1];
    if (interaction.user.id !== initiatorId) {
      await interaction.reply({ content: "This selection isn't for you.", ephemeral: true });
      return;
    }
    const mode = interaction.values[0]; // 'pp_to_ltc' or 'ltc_to_pp'
    // next: currency select
    const embed = new EmbedBuilder()
      .setTitle('Please choose the currency to use')
      .setDescription('Select **EUR (Euro)** or **USD (US Dollar)**')
      .setColor(0x000000);

    const currencySelect = new StringSelectMenuBuilder()
      .setCustomId(`select_currency|${interaction.user.id}|${mode}`)
      .setPlaceholder('Select currency')
      .addOptions([
        { label: 'Euro (EUR)', value: 'EUR', emoji: { name: '🇪🇺' } },
        { label: 'US Dollar (USD)', value: 'USD', emoji: { name: '🇺🇸' } }
      ]);

    const row = new ActionRowBuilder().addComponents(currencySelect);
    await interaction.update({ embeds: [embed], components: [row] });
    return;
  }

  // ---------- Select: select_currency ----------
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_currency')) {
    // customId = select_currency|userId|mode
    const [ , initiatorId, mode ] = interaction.customId.split('|');
    if (interaction.user.id !== initiatorId) {
      await interaction.reply({ content: "This selection isn't for you.", ephemeral: true });
      return;
    }
    const currency = interaction.values[0]; // 'EUR' or 'USD'

    // Open a modal to ask for amount
    const modal = new ModalBuilder()
      .setCustomId(`modal_amount|${interaction.user.id}|${mode}|${currency}`)
      .setTitle('Enter amount to exchange');

    const input = new TextInputBuilder()
      .setCustomId('amount_input')
      .setLabel('Enter amount (ex: 1.86))')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. 1.86')
      .setRequired(true);

    const row = new ActionRowBuilder().addComponents(input);
    modal.addComponents(row);

    await interaction.showModal(modal);
    return;
  }

  // ---------- Modal submit: amount ----------
  if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_amount')) {
    // customId = modal_amount|userId|mode|currency
    const [ , initiatorId, mode, currency ] = interaction.customId.split('|');
    if (interaction.user.id !== initiatorId) {
      await interaction.reply({ content: "This form isn't for you.", ephemeral: true });
      return;
    }
    const amountRaw = interaction.fields.getTextInputValue('amount_input');
    const amount = parseFloat(amountRaw.replace(',', '.'));
    if (isNaN(amount) || amount <= 0) {
      await interaction.reply({ content: 'Invalid amount. Please use a positive number like 1.86', ephemeral: true });
      return;
    }

    // compute fees and received amount
    const fee = calculateFee(amount);
    const received = +(amount - fee);

    // build confirmation embed with accept/decline
let humanMode;
switch (mode) {
  case 'pp_to_ltc':
    humanMode = 'PayPal to Litecoin';
    break;
  case 'ltc_to_pp':
    humanMode = 'Litecoin to PayPal';
    break;
  case 'btc_to_pp':
    humanMode = 'Bitecoin to PayPal';
    break;
  default:
    humanMode = mode;
}    const embed = new EmbedBuilder()
      .setTitle('Exchange details — please confirm')
      .setDescription(`**Mode:** ${humanMode}\n**Currency:** ${currency}\n\n**Amount you pay:** ${fmt(amount)} ${currency}\n**Fees: **${fmt(fee)} ${currency}\n**Amount you will receive:** ${fmt(received)} ${currency}`)
      .setColor(0x000000)
      .setFooter({ text: 'Click Accept to create a private ticket for the exchange' });

    // Buttons Accept (any user) & Decline (only staff?) - Decline at this stage will be for user to cancel
    const acceptBtn = new ButtonBuilder().setCustomId(`confirm_accept|${interaction.user.id}|${mode}|${currency}|${amount}`).setLabel('Accept').setStyle(ButtonStyle.Success).setEmoji({ name: '✅' });
    const cancelBtn = new ButtonBuilder().setCustomId(`confirm_cancel|${interaction.user.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary).setEmoji({ name: '❌' });

    const row = new ActionRowBuilder().addComponents(acceptBtn, cancelBtn);
    await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
    return;
  }

  // ---------- Button: confirm_cancel (user cancels) ----------
  if (interaction.isButton() && interaction.customId.startsWith('confirm_cancel')) {
    const [ , initiatorId ] = interaction.customId.split('|');
    if (interaction.user.id !== initiatorId) {
      await interaction.reply({ content: "You cannot cancel someone else's exchange.", ephemeral: true });
      return;
    }
    await interaction.update({ content: 'You cancelled the exchange flow.', embeds: [], components: [], ephemeral: true });
    return;
  }

  // ---------- Button: confirm_accept (user wants to proceed) ----------
  if (interaction.isButton() && interaction.customId.startsWith('confirm_accept')) {
    // customId = confirm_accept|userId|mode|currency|amount
    const [ , initiatorId, mode, currency, amountStr ] = interaction.customId.split('|');
    if (interaction.user.id !== initiatorId) {
      await interaction.reply({ content: "This action isn't for you.", ephemeral: true });
      return;
    }
    const amount = parseFloat(amountStr);
    const fee = calculateFee(amount);
    const received = +(amount - fee);
let humanMode;
switch (mode) {
  case 'pp_to_ltc':
    humanMode = 'PayPal to Litecoin';
    break;
  case 'ltc_to_pp':
    humanMode = 'Litecoin to PayPal';
    break;
  case 'btc_to_pp':
    humanMode = 'Bitecoin to PayPal';
    break;
  default:
    humanMode = mode;
}
    // create ticket channel in the same guild
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Could not create ticket: guild not found.', ephemeral: true });
      return;
    }

// Vérifie si l'utilisateur a déjà un ticket ouvert
let existingTicket = readTransactions().find(
  t => t.userId === interaction.user.id && t.status === 'pending'
);

if (existingTicket) {
  const channelStillExists = interaction.guild.channels.cache.has(existingTicket.channelId);
  
  if (channelStillExists) {
    // Ticket encore ouvert → on bloque
    await interaction.reply({
      content: `You already have an open ticket: <#${existingTicket.channelId}>. Please finish or close it before creating a new one.`,
      ephemeral: true
    });
    return;
  } else {
    // Ticket supprimé → on supprime son enregistrement pour débloquer l'utilisateur
    const all = readTransactions().filter(t => t.channelId !== existingTicket.channelId);
    writeTransactions(all);
    existingTicket = null;
  }
}
    // generate short name
    const shortId = genTXId().slice(0,6);
    const safeName = `ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g,'')}-${shortId}`;

    // create channel with permission overwrites: staff role + user + bot
    const perms = [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionsBitField.Flags.ViewChannel]
      },
      {
        id: STAFF_ROLE_ID,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory]
      },
      {
        id: interaction.user.id,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory]
      },
      {
        id: client.user.id,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ManageMessages, PermissionsBitField.Flags.EmbedLinks]
      }
    ];

    const channel = await guild.channels.create({
      name: safeName,
      type: 0, // GUILD_TEXT
      permissionOverwrites: perms,
      reason: `Ticket created for exchange by ${interaction.user.tag}`
    });

    // send ticket message with details and staff-only decline + finish buttons
    const ticketEmbed = new EmbedBuilder()
      .setTitle('New Exchange Ticket')
      .setDescription(`User: <@${interaction.user.id}>\nMode: **${humanMode}**\nCurrency: **${currency}**\nAmount: **${fmt(amount)} ${currency}**\nFee: **${fmt(fee)} ${currency}**\nTo receive: **${fmt(received)} ${currency}**\n\ndon´t forget to vouch on the channel <#1403472206654079077> with this message +rep id exch | Paypal -> Ltc [${fmt(received)} ${currency}] `)
      .setColor(0x000000)
      .setFooter({ text: `Ticket for ${interaction.user.tag}` });

    const declineBtn = new ButtonBuilder().setCustomId(`staff_decline|${interaction.user.id}|${channel.id}`).setLabel('Decline').setStyle(ButtonStyle.Danger).setEmoji({ name: '⛔' });
    const finishBtn = new ButtonBuilder().setCustomId(`staff_finish|${interaction.user.id}|${channel.id}|${amount}|${currency}|${mode}`).setLabel('Finish Exchange').setStyle(ButtonStyle.Success).setEmoji({ name: '🏁' });

    // ensure only staff can click by checking on click; button itself is visible but we'll block non-staff
    const row = new ActionRowBuilder().addComponents(declineBtn, finishBtn);

    await channel.send({ content: `<@&${STAFF_ROLE_ID}> • New exchange ticket`, embeds: [ticketEmbed], components: [row] });

    // send DM to user with details
    try {
      await interaction.user.send({
        embeds: [
          new EmbedBuilder()
            .setTitle('Your exchange ticket has been created')
            .setDescription(`We created a private ticket <#${channel.id}> for your exchange.\n\n**Mode:** ${humanMode}\n**Amount you pay:** ${fmt(amount)} ${currency} \n**Fees:**${fmt(fee)} ${currency}\n**Amount you will receive:** ${fmt(received)} ${currency}`)
            .setFooter({ text: `Ticket: ${channel.name}` })
            .setColor(0x000000)
        ]
      });
    } catch (err) {
      console.warn('Could not DM user', err);
      // continue anyway
    }

    // store temporary pending transaction in channel topic or simple in memory -> we'll store minimal pending record in transactions.json with status pending
    const txRecord = {
      txId: genTXId(),
      userId: interaction.user.id,
      mode: humanMode,
      currency,
      amount: fmt(amount),
      fee: fmt(fee),
      received: fmt(received),
      timestamp: new Date().toISOString(),
      status: 'pending',
      channelId: channel.id,
      staffId: null
    };
    const all = readTransactions();
    all.push(txRecord);
    writeTransactions(all);

    await interaction.update({ content: 'Ticket created. A staff member will handle your exchange inside the ticket channel.', embeds: [], components: [], ephemeral: true });

    return;
  }

  // ---------- Button: staff_decline ----------
  if (interaction.isButton() && interaction.customId.startsWith('staff_decline')) {
    // customId = staff_decline|userId|channelId
    const [ , targetUserId, ticketChannelId ] = interaction.customId.split('|');

    // only staff role members can use
    if (!interaction.member.roles.cache.has(STAFF_ROLE_ID) && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      await interaction.reply({ content: 'Only staff can decline exchanges.', ephemeral: true });
      return;
    }

    // mark transaction as declined
    const all = readTransactions();
    const tx = all.find(t => t.channelId === ticketChannelId && t.userId === targetUserId && t.status === 'pending');
    if (tx) {
      tx.status = 'declined';
      tx.staffId = interaction.user.id;
      tx.closedAt = new Date().toISOString();
      writeTransactions(all);
    }

    // send DM to user
    try {
      const user = await client.users.fetch(targetUserId);
      await user.send({
        embeds: [
          new EmbedBuilder()
            .setTitle('Your exchange has been declined')
            .setDescription(`**Transaction ID:** ${tx?.txId ?? 'N/A'}\nYour requested exchange has been declined by staff.\n\nIf you need help, contact support.`)
            .setColor(0xff6b6b)
        ]
      });
    } catch (err) {
      // ignore
    }

    // close (delete) the ticket channel or lock it
    const guild = interaction.guild;
    const ch = guild?.channels.cache.get(ticketChannelId);
    if (ch) {
      // we will lock channel and send a message announcing decline then delete after short time (optional)
      await ch.send({ embeds: [ new EmbedBuilder().setDescription('This ticket has been declined by staff. The ticket will be closed.').setColor(0xff6b6b) ] });
      // remove everyone's view except staff+bot
      try {
        await ch.permissionOverwrites.edit(targetUserId, { ViewChannel: false, SendMessages: false });
      } catch(e){}
      // optionally delete after 30s (we'll not auto-delete to avoid accidental loss)
    }

    await interaction.reply({ content: 'Declined — the user was notified and the ticket has been closed/locked.', ephemeral: true });
    return;
  }

  // ---------- Button: staff_finish ----------
  if (interaction.isButton() && interaction.customId.startsWith('staff_finish')) {
    // customId = staff_finish|userId|channelId|amount|currency|mode
    const [ , targetUserId, ticketChannelId, amountStr, currency, mode ] = interaction.customId.split('|');

    // only staff
    if (!interaction.member.roles.cache.has(STAFF_ROLE_ID) && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      await interaction.reply({ content: 'Only staff can finish exchanges.', ephemeral: true });
      return;
    }

    const amount = parseFloat(amountStr);
    const fee = calculateFee(amount);
    const received = +(amount - fee);
let humanMode;
switch (mode) {
  case 'pp_to_ltc':
    humanMode = '**<:7_pp:1403349203652055224>  <a:exchange_animated:1403349368752570450> <:7_ltc:1403349258719068301>**';
    break;
  case 'ltc_to_pp':
    humanMode = '**<:7_ltc:1403349258719068301> <a:exchange_animated:1403349368752570450> <:7_pp:1403349203652055224>**';
    break;
  case 'btcn_to_pp':
    humanMode = '**<:7_btc:1403349092981145761>** <a:exchange_animated:1403349368752570450> <:7_pp:1403349203652055224>**';
    break;
  default:
    humanMode = mode;
}
    // mark transaction as completed
    const all = readTransactions();
    // find the pending tx for this channel & user
    const tx = all.reverse().find(t => t.channelId === ticketChannelId && t.userId === targetUserId && t.status === 'pending');
    if (tx) {
      tx.status = 'completed';
      tx.staffId = interaction.user.id;
      tx.closedAt = new Date().toISOString();
      writeTransactions(all.reverse()); // we reversed earlier; reverse back
    } else {
      // no tx found: create one record (fallback)
      const newTx = {
        txId: genTXId(),
        userId: targetUserId,
        mode: humanMode,
        currency,
        amount: fmt(amount),
        fee: fmt(fee),
        received: fmt(received),
        timestamp: new Date().toISOString(),
        status: 'completed',
        channelId: ticketChannelId,
        staffId: interaction.user.id
      };
      const arr = readTransactions();
      arr.push(newTx);
      writeTransactions(arr);
    }

    // DM user to say accepted
    try {
      const user = await client.users.fetch(targetUserId);
      await user.send({
        embeds: [
          new EmbedBuilder()
            .setTitle('Your exchange has been completed ✅')
            .setDescription(`**Transaction ID:** ${tx?.txId ?? 'N/A'}\n**Mode:** ${humanMode}\n**You paid:** ${fmt(amount)} ${currency}\n**You received:** ${fmt(received)} ${currency}\n\nThank you for using our service.`)
            .setColor(0x000000)
        ]
      });
    } catch (err) {
      console.warn('Could not DM user on finish', err);
    }

// Définir les emojis pour sent et receive
let emojiSent, emojiReceive;

switch (mode) {
  case 'pp_to_ltc':
    emojiSent = '<:7_pp:1403349203652055224>'; 
    emojiReceive = '<:7_ltc:1403349258719068301>';
    break;
  case 'ltc_to_pp':
    emojiSent = '<:7_ltc:1403349258719068301>';
    emojiReceive = '<:7_pp:1403349203652055224>';
    break;
  case 'btc_to_pp':
    emojiSent = '<:7_btc:1403349092981145761>';
    emojiReceive = '<:7_pp:1403349203652055224>';
    break;
  default:
    emojiSent = '💸';
    emojiReceive = '💰';
}
    // Post in log channel
    try {
      const logCh = await client.channels.fetch(LOG_CHANNEL_ID);
      if (logCh && logCh.isTextBased()) {
        const completedEmbed = new EmbedBuilder()

.setThumbnail('https://hdhbydybd6d.onrender.com/image.png')
          .setTitle('Exchange completed')
          .setColor(0x000000)
          .setDescription(`

**Client Sent**       **Client Receive**
${emojiSent} ** ${fmt(amount)} ${currency}**         ${emojiReceive} ** ${fmt(received)} ${currency}**
-----------------------------------
**Mode:** ${humanMode} `)
          .setTimestamp();
        await logCh.send({ embeds: [completedEmbed] });
      }
    } catch (err) {
      console.warn('Could not post to log channel', err);
    }

    // Optionally close channel: set user to no-view and send message
    const guild = interaction.guild;
    const ch = guild?.channels.cache.get(ticketChannelId);
    if (ch) {
      await ch.send({ embeds: [ new EmbedBuilder().setDescription('Exchange finished by staff. This ticket will be closed/locked.').setColor(0x7ef2a5) ] });
      try {
        await ch.permissionOverwrites.edit(targetUserId, { ViewChannel: false, SendMessages: false });
      } catch (e) {}
    }

    await interaction.reply({ content: 'Exchange marked as completed and user notified.', ephemeral: true });
    return;
  }
});

// login
client.login(process.env.TOKEN || ''); // REPLACE with env var or literal token (env var recommended) 
