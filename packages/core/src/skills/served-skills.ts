import { combineSources, type SkillSource } from '@tanstack/ai-skills'
import { skillDirectory } from '@tanstack/ai-skills/node'

type ServedSkillsParams = {
  dirs: readonly string[]
  sources?: readonly SkillSource[]
}

export function servedSkills({ dirs, sources = [] }: ServedSkillsParams) {
  const catalog = combineSources([skillDirectory([...dirs]), ...sources])

  return async (name: string) => {
    const listed = await catalog.list()

    return listed.some((skill) => {
      return skill.name === name
    })
  }
}

export type ServesSkill = ReturnType<typeof servedSkills>
