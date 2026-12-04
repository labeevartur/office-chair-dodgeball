// Общие настройки для проектора и телефона
export const PEER_PREFIX = 'ocdb-v1-';
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPRSTUVWXYZ23456789';
export const DASH_COOLDOWN = 2000; // мс

export const COLORS = [
  '#ff2e88', '#00e5ff', '#ffd400', '#7cff4f', '#b26bff', '#ff7a1a',
  '#00ffb3', '#ff4f4f', '#4f7cff', '#f0f0ff', '#ff9ef0', '#a8ff00',
  '#00a2ff', '#ffb36b', '#c0ff9e', '#ff006a', '#6bfff2', '#e6b800',
  '#9e8cff', '#ff5ec4'
];

// Офисные персонажи: emoji для телефона, аксессуар для 3D
export const CHARACTERS = [
  { id: 'boss',   name: 'Начальник отдела', emoji: '👔', acc: 'tie' },
  { id: 'it',     name: 'Айтишник',        emoji: '🤓', acc: 'glasses' },
  { id: 'hr',     name: 'Эйчар',           emoji: '💁', acc: 'bun' },
  { id: 'acc',    name: 'Бухгалтер',       emoji: '🧮', acc: 'visor' },
  { id: 'intern', name: 'Стажёр',          emoji: '🧢', acc: 'cap' },
  { id: 'admin',  name: 'Сисадмин',        emoji: '🧔', acc: 'beard' },
  { id: 'design', name: 'Дизайнер',        emoji: '🎨', acc: 'beret' },
  { id: 'sales',  name: 'Продажник',       emoji: '📞', acc: 'headset' },
  { id: 'ceo',    name: 'Генеральный',     emoji: '👑', acc: 'crown' },
  { id: 'lawyer', name: 'Юрист',           emoji: '⚖️', acc: 'glasses' },
  { id: 'pm',     name: 'Проджект',        emoji: '📋', acc: 'headset' },
  { id: 'office', name: 'Офис-менеджер',   emoji: '☕', acc: 'bun' },
];

export const BOT_NAMES = [
  'Вася', 'Петя', 'Света', 'Игорь Петрович', 'Марина', 'Олег', 'Ксюша', 'Дима',
  'Галина Ивановна', 'Артём', 'Лена', 'Серёга', 'Юля', 'Михалыч', 'Аня', 'Кирилл',
  'Наташа', 'Стас', 'Вика', 'Женя'
];

export function makeRoomCode(len = 4) {
  let s = '';
  const a = new Uint32Array(len); crypto.getRandomValues(a);
  for (let i = 0; i < len; i++) s += ROOM_ALPHABET[a[i] % ROOM_ALPHABET.length];
  return s;
}

export function cleanRoom(s) {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

// STUN + публичные TURN-сервера PeerJS (UDP и TCP — для «строгих» офисных сетей)
export const PEER_OPTS = {
  debug: 1,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478',
               'turn:eu-0.turn.peerjs.com:3478?transport=tcp', 'turn:us-0.turn.peerjs.com:3478?transport=tcp'],
        username: 'peerjs', credential: 'peerjsp' }
    ],
    sdpSemantics: 'unified-plan'
  }
};
