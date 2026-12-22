import { beforeEach, describe, expect, it } from 'vitest'

import {
  moveVideo,
  readStretch,
  saveStretch,
  STARTING_VIDEOS,
  STRETCH_KEY,
  videoId,
} from './stretch'

const ID = 'yLDAHd_C7G0'

beforeEach(() => localStorage.clear())

describe('the link check', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?pp=abc&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}/`,
    `  HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}  `,
  ])('takes %s', (link) => {
    expect(videoId(link)).toBe(ID)
  })

  it.each([
    '',
    ID,
    `http://www.youtube.com/watch?v=${ID}`,
    `youtube.com/watch?v=${ID}`,
    `https:youtube.com/watch?v=${ID}`,
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://www.youtube.com/',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/@MadFit',
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${ID}x`,
    `https://youtu.be/${ID}/more`,
  ])('refuses %j', (link) => {
    expect(videoId(link)).toBeNull()
  })

  it.each([
    `https://youtube.com.example.com/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`,
    `https://youtube.co/watch?v=${ID}`,
    `https://youtu.be.example.com/${ID}`,
    `https://youtube.com@example.com/watch?v=${ID}`,
    `https://user@youtube.com/watch?v=${ID}`,
    `https://youtube.com:8080/watch?v=${ID}`,
    `https://example.com/https://youtube.com/watch?v=${ID}`,
    `https://example.com/?u=https://youtu.be/${ID}`,
    `https://example.com\\@youtube.com/watch?v=${ID}`,
    // A Cyrillic о.
    `https://yоutube.com/watch?v=${ID}`,
    `https://youtube.com./watch?v=${ID}`,
  ])('refuses the look-alike %s', (link) => {
    expect(videoId(link)).toBeNull()
  })
})

describe('the list', () => {
  it('starts with six videos, two each of about 5, 10 and 20 minutes', () => {
    const list = readStretch()
    expect(list).toEqual(STARTING_VIDEOS)
    expect(list.map((v) => v.minutes)).toEqual([6, 6, 10, 11, 20, 21])
    for (const v of list) expect(videoId(`https://youtu.be/${v.id}`)).toBe(v.id)
  })

  it('keeps an emptied list empty', () => {
    saveStretch([])
    expect(readStretch()).toEqual([])
  })

  it('drops a bad or repeated entry, keeps the rest', () => {
    localStorage.setItem(
      STRETCH_KEY,
      JSON.stringify([
        { id: ID, name: 'One', minutes: 10 },
        { id: 'https://example.com', name: 'Two', minutes: 5 },
        { id: ID, name: 'Again', minutes: 5 },
        { id: 'whf9pRHbH0o', name: '  ', minutes: 5 },
        { id: 'whf9pRHbH0o', name: 'Three', minutes: -1 },
        null,
      ]),
    )
    expect(readStretch()).toEqual([
      { id: ID, name: 'One', minutes: 10 },
      { id: 'whf9pRHbH0o', name: 'Three', minutes: null },
    ])
  })

  it('falls back to the starting videos when unreadable', () => {
    localStorage.setItem(STRETCH_KEY, '{nope')
    expect(readStretch()).toEqual(STARTING_VIDEOS)
  })

  it('moves a video one place, never off an end', () => {
    const list = [...STARTING_VIDEOS].slice(0, 3)
    const ids = (l: typeof list) => l.map((v) => v.id)
    const [a, b, c] = ids(list)
    expect(ids(moveVideo(list, 1, -1))).toEqual([b, a, c])
    expect(ids(moveVideo(list, 1, 1))).toEqual([a, c, b])
    expect(moveVideo(list, 0, -1)).toBe(list)
    expect(moveVideo(list, 2, 1)).toBe(list)
  })
})
