#pragma once

#include <memory>
#include <string>
#include <vector>

namespace violet::editor
{
class editor_command
{
public:
    virtual ~editor_command() = default;

    virtual std::string get_label() const = 0;
    virtual void execute() = 0;
    virtual void undo() = 0;
};

class command_history
{
public:
    void push_and_execute(std::unique_ptr<editor_command> command);

    bool undo();
    bool redo();

    bool can_undo() const noexcept
    {
        return !m_undo_stack.empty();
    }

    bool can_redo() const noexcept
    {
        return !m_redo_stack.empty();
    }

    void clear();

private:
    std::vector<std::unique_ptr<editor_command>> m_undo_stack;
    std::vector<std::unique_ptr<editor_command>> m_redo_stack;
};
} // namespace violet::editor
