#include "commands/command_history.hpp"

namespace violet::editor
{
void command_history::push_and_execute(std::unique_ptr<editor_command> command)
{
    if (command == nullptr)
    {
        return;
    }

    command->execute();
    m_undo_stack.push_back(std::move(command));
    m_redo_stack.clear();
}

bool command_history::undo()
{
    if (m_undo_stack.empty())
    {
        return false;
    }

    std::unique_ptr<editor_command> command = std::move(m_undo_stack.back());
    m_undo_stack.pop_back();
    command->undo();
    m_redo_stack.push_back(std::move(command));
    return true;
}

bool command_history::redo()
{
    if (m_redo_stack.empty())
    {
        return false;
    }

    std::unique_ptr<editor_command> command = std::move(m_redo_stack.back());
    m_redo_stack.pop_back();
    command->execute();
    m_undo_stack.push_back(std::move(command));
    return true;
}

void command_history::clear()
{
    m_undo_stack.clear();
    m_redo_stack.clear();
}
} // namespace violet::editor
